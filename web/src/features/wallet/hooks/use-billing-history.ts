/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import i18next from 'i18next'
import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'

import { useDebounce } from '@/hooks/use-debounce'
import { handleServerError } from '@/lib/handle-server-error'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import {
  getUserBillingHistory,
  getAllBillingHistory,
  completeOrder,
  reviewAlipayOrder,
  isApiSuccess,
} from '../api'
import type { ReviewAlipayOrderRequest, TopupRecord } from '../types'

// ============================================================================
// Billing History Hook
// ============================================================================

interface UseBillingHistoryOptions {
  /** Load history only while its view is open. */
  enabled?: boolean
  /** Initial page number */
  initialPage?: number
  /** Initial page size */
  initialPageSize?: number
  initialKeyword?: string
}

export function useBillingHistory(options: UseBillingHistoryOptions = {}) {
  const {
    enabled = true,
    initialPage = 1,
    initialPageSize = 10,
    initialKeyword = '',
  } = options
  const userId = useAuthStore((state) => state.auth.user?.id)
  const isPlatformAdmin = useAuthStore(
    (state) => state.auth.user?.role === ROLE.SUPER_ADMIN
  )
  const accountScope = `${userId}:${isPlatformAdmin}`
  const [stateScope, setStateScope] = useState(accountScope)
  const scopeMatches = stateScope === accountScope

  const [records, setRecords] = useState<TopupRecord[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(initialPage)
  const [pageSize, setPageSize] = useState(initialPageSize)
  const [keyword, setKeyword] = useState(initialKeyword)
  const debouncedKeyword = useDebounce(keyword)
  const requestIdRef = useRef(0)
  const completionIdRef = useRef(0)
  const [loading, setLoading] = useState(false)
  const [completing, setCompleting] = useState(false)

  // Clear account-owned state before loading a new user's history.
  useEffect(() => {
    setStateScope(accountScope)
    setRecords([])
    setTotal(0)
    setPage(initialPage)
    setPageSize(initialPageSize)
    setKeyword(initialKeyword)
    setLoading(false)
    setCompleting(false)
  }, [accountScope, initialKeyword, initialPage, initialPageSize])

  useEffect(() => {
    setCompleting(false)
    return () => {
      requestIdRef.current += 1
      completionIdRef.current += 1
    }
  }, [accountScope, enabled])

  /**
   * Fetch billing history
   */
  const fetchBillingHistory = useCallback(async () => {
    if (!enabled || !userId || !scopeMatches || keyword !== debouncedKeyword) {
      return
    }
    const requestId = ++requestIdRef.current
    const isCurrentRequest = () => {
      const currentUser = useAuthStore.getState().auth.user
      return (
        requestId === requestIdRef.current &&
        currentUser?.id === userId &&
        (currentUser.role === ROLE.SUPER_ADMIN) === isPlatformAdmin
      )
    }
    setLoading(true)
    try {
      const response = isPlatformAdmin
        ? await getAllBillingHistory(page, pageSize, debouncedKeyword)
        : await getUserBillingHistory(page, pageSize, debouncedKeyword)

      if (!isCurrentRequest()) return

      if (isApiSuccess(response) && response.data) {
        setRecords(response.data.items || [])
        setTotal(response.data.total || 0)
      } else {
        handleServerError(response, i18next.t('Failed to load billing history'))
        setRecords([])
        setTotal(0)
      }
    } catch (error) {
      if (!isCurrentRequest()) return
      handleServerError(error, i18next.t('Failed to load billing history'))
      setRecords([])
      setTotal(0)
    } finally {
      if (isCurrentRequest()) {
        setLoading(false)
      }
    }
  }, [
    debouncedKeyword,
    enabled,
    isPlatformAdmin,
    keyword,
    page,
    pageSize,
    scopeMatches,
    userId,
  ])

  /**
   * Complete a pending order (platform administrator only).
   */
  const handleCompleteOrder = useCallback(
    async (
      tradeNo: string,
      review?: Omit<ReviewAlipayOrderRequest, 'trade_no'>
    ) => {
      const currentUser = useAuthStore.getState().auth.user
      if (
        !enabled ||
        !scopeMatches ||
        !isPlatformAdmin ||
        currentUser?.id !== userId ||
        currentUser?.role !== ROLE.SUPER_ADMIN
      ) {
        toast.error(i18next.t('Admin access required'))
        return false
      }

      const completionId = ++completionIdRef.current
      const isCurrentCompletion = () => {
        const actor = useAuthStore.getState().auth.user
        return (
          completionId === completionIdRef.current &&
          actor?.id === userId &&
          actor?.role === ROLE.SUPER_ADMIN
        )
      }
      setCompleting(true)
      try {
        const response = review
          ? await reviewAlipayOrder({ trade_no: tradeNo, ...review })
          : await completeOrder({ trade_no: tradeNo })
        if (!isCurrentCompletion()) return false
        if (isApiSuccess(response)) {
          toast.success(i18next.t('Order completed successfully'))
          // Refresh the list
          await fetchBillingHistory()
          return isCurrentCompletion()
        } else {
          handleServerError(response, i18next.t('Failed to complete order'))
          return false
        }
      } catch (error) {
        if (!isCurrentCompletion()) return false
        handleServerError(error, i18next.t('Failed to complete order'))
        return false
      } finally {
        if (isCurrentCompletion()) setCompleting(false)
      }
    },
    [enabled, fetchBillingHistory, isPlatformAdmin, scopeMatches, userId]
  )

  /**
   * Change page
   */
  const handlePageChange = useCallback((newPage: number) => {
    setPage(newPage)
  }, [])

  /**
   * Change page size
   */
  const handlePageSizeChange = useCallback((newPageSize: number) => {
    setPageSize(newPageSize)
    setPage(1) // Reset to first page when changing page size
  }, [])

  /**
   * Search by keyword
   */
  const handleSearch = useCallback((newKeyword: string) => {
    requestIdRef.current += 1
    setKeyword(newKeyword)
    setPage(1) // Reset to first page when searching
  }, [])

  // Fetch data after the search draft has settled.
  useEffect(() => {
    if (keyword !== debouncedKeyword) return

    fetchBillingHistory()
  }, [debouncedKeyword, fetchBillingHistory, keyword])

  return {
    records: scopeMatches ? records : [],
    total: scopeMatches ? total : 0,
    page: scopeMatches ? page : initialPage,
    pageSize: scopeMatches ? pageSize : initialPageSize,
    keyword: scopeMatches ? keyword : '',
    loading: enabled && !!userId && (!scopeMatches || loading),
    completing: scopeMatches && completing,
    isPlatformAdmin,
    userId,
    handlePageChange,
    handlePageSizeChange,
    handleSearch,
    handleCompleteOrder,
    refresh: fetchBillingHistory,
  }
}
