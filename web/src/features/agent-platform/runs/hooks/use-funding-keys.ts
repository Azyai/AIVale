import { CancelledError, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import {
  isCurrentWorkspaceWriteSession,
  type WorkspaceWriteSession,
} from '../../lib/workspace-write-transport'
import { listRunFundingTokens } from '../api'
import { useFundingPreference } from './funding-preference'

export function useFundingKeys(
  workspaceId: string,
  session: WorkspaceWriteSession,
  enabled: boolean,
  purpose: 'agent' | 'relay' = 'agent'
) {
  const preference = useFundingPreference(session.userId)
  const scope = `${session.userId}:${session.sessionId}`
  const preferenceSnapshot = `${preference.state}:${preference.id}`
  const [saveResult, setSaveResult] = useState<{
    scope: string
    snapshot: string
    status: 'saved' | 'error'
  }>()
  const saveStatus =
    saveResult?.scope === scope &&
    (saveResult.status === 'saved' ||
      saveResult.snapshot === preferenceSnapshot)
      ? saveResult.status
      : undefined
  const funding = useQuery({
    queryKey: [
      'agent-platform',
      'run-funding',
      workspaceId,
      session.userId,
      session.sessionId,
      purpose,
    ],
    enabled,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    refetchInterval: 30_000,
    meta: { errorToast: false, errorRedirect: false },
    queryFn: async ({ signal }) => {
      if (!isCurrentWorkspaceWriteSession(session) || signal.aborted) {
        throw new CancelledError({ silent: true })
      }
      const result = await listRunFundingTokens(
        workspaceId,
        1,
        '',
        signal,
        purpose
      )
      if (!result.personal) {
        throw new Error('Personal funding directory required')
      }
      const items = [...result.items]
      let nextPage = 2
      let more = result.hasMore
      while (more && nextPage <= 400) {
        if (!isCurrentWorkspaceWriteSession(session) || signal.aborted) {
          throw new CancelledError({ silent: true })
        }
        const next = await listRunFundingTokens(
          workspaceId,
          nextPage++,
          '',
          signal,
          purpose
        )
        if (!next.personal || next.total !== result.total) {
          throw new Error('Funding directory changed')
        }
        items.push(...next.items)
        more = next.hasMore
      }
      if (more) throw new Error('Funding directory limit exceeded')
      const complete = [
        ...new Map(items.map((item) => [item.id, item])).values(),
      ]
      if (complete.length !== result.total) {
        throw new Error('Funding directory incomplete')
      }
      if (!isCurrentWorkspaceWriteSession(session) || signal.aborted) {
        throw new CancelledError({ silent: true })
      }
      return { ...result, items: complete, hasMore: false }
    },
  })
  const fundingLive =
    enabled &&
    isCurrentWorkspaceWriteSession(session) &&
    funding.isFetchedAfterMount &&
    funding.fetchStatus === 'idle' &&
    !funding.isError &&
    Boolean(funding.data)
  const savePreference = preference.save
  useEffect(() => {
    if (
      !fundingLive ||
      preference.state !== 'missing' ||
      saveStatus === 'error'
    ) {
      return
    }
    const first = funding.data?.items.find((item) => item.available)
    if (!first) return
    const saved = savePreference(first.id, true)
    setSaveResult({
      scope,
      snapshot: preferenceSnapshot,
      status: saved ? 'saved' : 'error',
    })
  }, [
    fundingLive,
    funding.data,
    preference.state,
    preferenceSnapshot,
    saveStatus,
    savePreference,
    scope,
  ])
  const selected = fundingLive
    ? funding.data?.items.find(
        (item) => item.id === preference.id && item.available
      )
    : undefined
  return {
    funding,
    fundingLive,
    preferredId: preference.id,
    preferenceState: preference.state,
    saveStatus,
    selectedId: selected?.id ?? '',
    rememberKey(id: string): boolean {
      if (
        !fundingLive ||
        !isCurrentWorkspaceWriteSession(session) ||
        !funding.data?.items.some((item) => item.id === id && item.available)
      ) {
        return false
      }
      const saved = preference.save(id)
      setSaveResult({
        scope,
        snapshot: preferenceSnapshot,
        status: saved ? 'saved' : 'error',
      })
      return saved
    },
  }
}
