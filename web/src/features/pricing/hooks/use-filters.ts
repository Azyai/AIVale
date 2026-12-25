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
import { useSearch } from '@tanstack/react-router'
import { useMemo, useCallback, useState } from 'react'

import { useDebounce } from '@/hooks/use-debounce'

import {
  FILTER_ALL,
  DEFAULT_PRICING_SORT,
  SORT_OPTIONS,
  QUOTA_TYPES,
  ENDPOINT_TYPES,
  DEFAULT_TOKEN_UNIT,
  VIEW_MODES,
  type ModelCategoryFilter,
  type ViewMode,
} from '../constants'
import { filterAndSortModels, extractAllTags } from '../lib/filters'
import type { PricingModel, TokenUnit } from '../types'
import { useBillingClock, usesBillingTime } from './use-billing-time'

type FilterState = {
  search?: string
  sort?: string
  category?: ModelCategoryFilter
  vendor?: string
  group?: string
  quotaType?: string
  endpointType?: string
  inputModality?: string
  outputModality?: string
  tag?: string
  tokenUnit?: TokenUnit
  view?: ViewMode
  rechargePrice?: boolean
  priceMin?: number
  priceMax?: number
  freeOnly?: boolean
}

function normalizeViewMode(value: unknown): ViewMode {
  if (value === VIEW_MODES.TABLE) {
    return VIEW_MODES.TABLE
  }
  return VIEW_MODES.CARD
}

export function useFilters(models: PricingModel[]) {
  const search = useSearch({ from: '/pricing/' })
  const [filterState, setFilterState] = useState<FilterState>(() => ({
    search: search.search,
    sort: search.sort,
    vendor: search.vendor,
    group: search.group,
    quotaType: search.quotaType,
    endpointType: search.endpointType,
    inputModality: search.inputModality,
    outputModality: search.outputModality,
    tag: search.tag,
    tokenUnit: search.tokenUnit,
    view: search.view,
    rechargePrice: search.rechargePrice,
    priceMin: search.priceMin,
    priceMax: search.priceMax,
    freeOnly: search.freeOnly,
  }))

  const searchInput = filterState.search || ''
  const debouncedSearchInput = useDebounce(searchInput, 200)
  const sortBy = filterState.sort || DEFAULT_PRICING_SORT
  const categoryFilter = filterState.category ?? FILTER_ALL
  const vendorFilter = filterState.vendor || FILTER_ALL
  const groupFilter = filterState.group || FILTER_ALL
  const quotaTypeFilter = filterState.quotaType || QUOTA_TYPES.ALL
  const endpointTypeFilter = filterState.endpointType || ENDPOINT_TYPES.ALL
  const inputModalityFilter = filterState.inputModality || FILTER_ALL
  const outputModalityFilter = filterState.outputModality || FILTER_ALL
  const tagFilter = filterState.tag || FILTER_ALL
  const tokenUnit: TokenUnit =
    filterState.tokenUnit === 'K' ? 'K' : DEFAULT_TOKEN_UNIT
  const viewMode = normalizeViewMode(filterState.view)
  const showRechargePrice = filterState.rechargePrice === true
  const freeOnly = filterState.freeOnly === true
  const priceRange = useMemo<[number, number] | undefined>(
    () =>
      filterState.priceMin != null || filterState.priceMax != null
        ? [
            filterState.priceMin ?? 0,
            filterState.priceMax ?? Number.POSITIVE_INFINITY,
          ]
        : undefined,
    [filterState.priceMin, filterState.priceMax]
  )
  const priceRangeActive =
    (filterState.priceMin != null && filterState.priceMin > 0) ||
    filterState.priceMax != null

  const updateFilters = useCallback((updates: Record<string, unknown>) => {
    setFilterState((prev) => {
      const next: Record<string, unknown> = { ...prev, ...updates }
      for (const key of Object.keys(next)) {
        if (next[key] === undefined || next[key] === null) {
          delete next[key]
        }
      }
      return next as FilterState
    })
  }, [])

  const setSearchInput = useCallback(
    (v: string) => updateFilters({ search: v || undefined }),
    [updateFilters]
  )
  const setSortBy = useCallback(
    (v: string) =>
      updateFilters({ sort: v === DEFAULT_PRICING_SORT ? undefined : v }),
    [updateFilters]
  )
  const setCategoryFilter = useCallback(
    (v: ModelCategoryFilter) =>
      updateFilters({ category: v === FILTER_ALL ? undefined : v }),
    [updateFilters]
  )
  const setVendorFilter = useCallback(
    (v: string) => updateFilters({ vendor: v === FILTER_ALL ? undefined : v }),
    [updateFilters]
  )
  const setGroupFilter = useCallback(
    (v: string) => updateFilters({ group: v === FILTER_ALL ? undefined : v }),
    [updateFilters]
  )
  const setQuotaTypeFilter = useCallback(
    (v: string) =>
      updateFilters({ quotaType: v === QUOTA_TYPES.ALL ? undefined : v }),
    [updateFilters]
  )
  const setEndpointTypeFilter = useCallback(
    (v: string) =>
      updateFilters({
        endpointType: v === ENDPOINT_TYPES.ALL ? undefined : v,
      }),
    [updateFilters]
  )
  const setTagFilter = useCallback(
    (v: string) => updateFilters({ tag: v === FILTER_ALL ? undefined : v }),
    [updateFilters]
  )
  const setInputModalityFilter = useCallback(
    (v: string) =>
      updateFilters({ inputModality: v === FILTER_ALL ? undefined : v }),
    [updateFilters]
  )
  const setOutputModalityFilter = useCallback(
    (v: string) =>
      updateFilters({ outputModality: v === FILTER_ALL ? undefined : v }),
    [updateFilters]
  )
  const setTokenUnit = useCallback(
    (v: TokenUnit) =>
      updateFilters({ tokenUnit: v === DEFAULT_TOKEN_UNIT ? undefined : v }),
    [updateFilters]
  )
  const setViewMode = useCallback(
    (v: ViewMode) =>
      updateFilters({ view: v === VIEW_MODES.CARD ? undefined : v }),
    [updateFilters]
  )
  const setShowRechargePrice = useCallback(
    (v: boolean) => updateFilters({ rechargePrice: v || undefined }),
    [updateFilters]
  )
  const setPriceRange = useCallback(
    (range: [number, number] | undefined) => {
      const min = range?.[0]
      const max = range?.[1]
      updateFilters({
        priceMin: min != null && min > 0 ? min : undefined,
        priceMax: max != null && Number.isFinite(max) ? max : undefined,
      })
    },
    [updateFilters]
  )
  const setFreeOnly = useCallback(
    (v: boolean) => updateFilters({ freeOnly: v || undefined }),
    [updateFilters]
  )

  const availableTags = useMemo(() => {
    if (!models || models.length === 0) return []
    return extractAllTags(models)
  }, [models])

  const timedOffers = useMemo(
    () =>
      sortBy === SORT_OPTIONS.OFFERS_FIRST &&
      models.some(
        (model) =>
          model.model_list_prices && usesBillingTime(model.billing_expr)
      ),
    [models, sortBy]
  )
  const billingTime = useBillingClock(timedOffers)

  const filteredModels = useMemo(() => {
    if (!models || models.length === 0) return []

    return filterAndSortModels(models, {
      search: debouncedSearchInput,
      category: categoryFilter,
      vendor: vendorFilter,
      group: groupFilter,
      quotaType: quotaTypeFilter,
      endpointType: endpointTypeFilter,
      inputModality: inputModalityFilter,
      outputModality: outputModalityFilter,
      tag: tagFilter,
      sortBy,
      priceRange,
      freeOnly,
      now: billingTime === undefined ? undefined : new Date(billingTime),
    })
  }, [
    models,
    debouncedSearchInput,
    categoryFilter,
    vendorFilter,
    groupFilter,
    quotaTypeFilter,
    endpointTypeFilter,
    inputModalityFilter,
    outputModalityFilter,
    tagFilter,
    sortBy,
    priceRange,
    freeOnly,
    billingTime,
  ])

  const activeFilterCount = useMemo(
    () =>
      (categoryFilter !== FILTER_ALL ? 1 : 0) +
      (vendorFilter !== FILTER_ALL ? 1 : 0) +
      (groupFilter !== FILTER_ALL ? 1 : 0) +
      (quotaTypeFilter !== QUOTA_TYPES.ALL ? 1 : 0) +
      (endpointTypeFilter !== ENDPOINT_TYPES.ALL ? 1 : 0) +
      (inputModalityFilter !== FILTER_ALL ? 1 : 0) +
      (outputModalityFilter !== FILTER_ALL ? 1 : 0) +
      (tagFilter !== FILTER_ALL ? 1 : 0) +
      (priceRangeActive ? 1 : 0) +
      (freeOnly ? 1 : 0),
    [
      categoryFilter,
      vendorFilter,
      groupFilter,
      quotaTypeFilter,
      endpointTypeFilter,
      inputModalityFilter,
      outputModalityFilter,
      tagFilter,
      priceRangeActive,
      freeOnly,
    ]
  )

  const clearFilters = useCallback(() => {
    updateFilters({
      category: undefined,
      vendor: undefined,
      group: undefined,
      quotaType: undefined,
      endpointType: undefined,
      inputModality: undefined,
      outputModality: undefined,
      tag: undefined,
      priceMin: undefined,
      priceMax: undefined,
      freeOnly: undefined,
    })
  }, [updateFilters])

  const clearSearch = useCallback(() => {
    updateFilters({ search: undefined })
  }, [updateFilters])

  return {
    searchInput,
    sortBy,
    categoryFilter,
    vendorFilter,
    groupFilter,
    quotaTypeFilter,
    endpointTypeFilter,
    inputModalityFilter,
    outputModalityFilter,
    tagFilter,
    tokenUnit,
    viewMode,
    showRechargePrice,
    priceRange,
    freeOnly,
    setSearchInput,
    setSortBy,
    setCategoryFilter,
    setVendorFilter,
    setGroupFilter,
    setQuotaTypeFilter,
    setEndpointTypeFilter,
    setInputModalityFilter,
    setOutputModalityFilter,
    setTagFilter,
    setTokenUnit,
    setViewMode,
    setShowRechargePrice,
    setPriceRange,
    setFreeOnly,
    filteredModels,
    hasActiveFilters: activeFilterCount > 0,
    activeFilterCount,
    availableTags,
    clearFilters,
    clearSearch,
  }
}
