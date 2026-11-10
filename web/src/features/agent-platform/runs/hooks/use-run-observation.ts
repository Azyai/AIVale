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
import { CancelledError, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'

import { useAuthStore } from '@/stores/auth-store'

import {
  isCurrentWorkspaceWriteSession,
  type WorkspaceWriteSession,
} from '../../lib/workspace-write-transport'
import { AgentRunApiError, getRun } from '../api'
import { streamRunEvents } from '../lib/event-stream'
import {
  runIdSchema,
  type RunDetail,
  type RunEvent,
  type RunStatus,
} from '../schemas'

export function isTerminalRun(status: RunStatus): boolean {
  return ['succeeded', 'failed', 'cancelled', 'timed_out'].includes(status)
}

export function useRunSession(): WorkspaceWriteSession | undefined {
  const userId = useAuthStore((state) => state.auth.user?.id)
  const sessionId = useAuthStore((state) => state.auth.session?.sid)
  const signedIn = useAuthStore((state) => Boolean(state.auth.accessToken))
  return userId && sessionId && signedIn ? { userId, sessionId } : undefined
}

type Connection = 'connecting' | 'live' | 'reconnecting' | 'ended' | 'stopped'
type RunReadResult =
  | { kind: 'ready'; run: RunDetail }
  | { kind: 'unavailable' | 'oversized' | 'error' }

export function useRunObservation(
  workspaceId: string,
  runId: string,
  sessionInput: WorkspaceWriteSession
) {
  const session = useMemo(
    () => ({ userId: sessionInput.userId, sessionId: sessionInput.sessionId }),
    [sessionInput.userId, sessionInput.sessionId]
  )
  const current = useRunSession()
  const valid =
    runIdSchema.safeParse(workspaceId).success &&
    runIdSchema.safeParse(runId).success
  const identityMatches =
    current?.userId === session.userId &&
    current?.sessionId === session.sessionId
  const [events, setEvents] = useState<RunEvent[]>([])
  const [connection, setConnection] = useState<Connection>('connecting')
  const [cursorReset, setCursorReset] = useState(false)
  const [trimmed, setTrimmed] = useState(false)
  const [reconnect, setReconnect] = useState(0)
  const lastSeq = useRef(0)
  const receivedCount = useRef(0)
  const client = useQueryClient()
  const queryKey = useMemo(
    () =>
      [
        'agent-platform',
        'runs',
        session.userId,
        session.sessionId,
        workspaceId,
        runId,
      ] as const,
    [session.userId, session.sessionId, workspaceId, runId]
  )
  const query = useQuery<RunReadResult>({
    queryKey,
    enabled: valid && identityMatches,
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: 'always',
    refetchInterval: (entry) =>
      entry.state.data?.kind === 'ready' &&
      isTerminalRun(entry.state.data.run.status)
        ? 30_000
        : 15_000,
    refetchIntervalInBackground: false,
    meta: { errorToast: false, errorRedirect: false },
    queryFn: async ({ signal }) => {
      if (!isCurrentWorkspaceWriteSession(session) || signal.aborted) {
        throw new CancelledError({ silent: true })
      }
      try {
        const run = await getRun(workspaceId, runId, signal)
        if (!isCurrentWorkspaceWriteSession(session) || signal.aborted) {
          throw new CancelledError({ silent: true })
        }
        return { kind: 'ready', run } as const
      } catch (error) {
        if (!isCurrentWorkspaceWriteSession(session) || signal.aborted) {
          throw new CancelledError({ silent: true })
        }
        if (error instanceof AgentRunApiError) {
          if ([401, 403, 404].includes(error.status ?? 0)) {
            return { kind: 'unavailable' } as const
          }
          if (error.status === 413) return { kind: 'oversized' } as const
        }
        client.setQueryData<RunReadResult>(queryKey, { kind: 'error' })
        throw error
      }
    },
  })
  const mayObserve =
    valid && identityMatches && query.data?.kind === 'ready' && !query.isError
  const refetch = useRef(query.refetch)
  refetch.current = query.refetch

  useEffect(() => {
    if (!mayObserve) {
      setEvents([])
      lastSeq.current = 0
      receivedCount.current = 0
      return
    }
    let alive = true
    let controller: AbortController | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let refreshTimer: ReturnType<typeof setTimeout> | undefined
    let failures = 0
    let resetOnce = false

    const active = () => alive && isCurrentWorkspaceWriteSession(session)
    async function connect() {
      if (!active() || document.visibilityState === 'hidden') return
      controller?.abort()
      const attempt = new AbortController()
      controller = attempt
      const started = Date.now()
      const before = lastSeq.current
      setConnection(failures ? 'reconnecting' : 'connecting')
      try {
        const result = await streamRunEvents({
          workspaceId,
          runId,
          session,
          afterSeq: lastSeq.current,
          signal: attempt.signal,
          onOpen: () => {
            if (active()) setConnection('live')
          },
          onEvent: (event) => {
            if (
              !active() ||
              attempt.signal.aborted ||
              event.seq <= lastSeq.current
            ) {
              return
            }
            lastSeq.current = event.seq
            if (++receivedCount.current > 200) setTrimmed(true)
            setEvents((previous) => [...previous.slice(-199), event])
            if (refreshTimer === undefined) {
              refreshTimer = setTimeout(() => {
                refreshTimer = undefined
                if (active()) void refetch.current()
              }, 100)
            }
          },
        })
        if (!active() || attempt.signal.aborted) return
        if (result.reason === 'cursor_expired') {
          setEvents([])
          receivedCount.current = 0
          setCursorReset(true)
          lastSeq.current = 0
          const latest = await refetch.current()
          if (!active() || latest.data?.kind !== 'ready' || latest.isError) {
            return
          }
          if (resetOnce) {
            setConnection('stopped')
            return
          }
          resetOnce = true
          timer = setTimeout(() => {
            void connect()
          }, 500)
          return
        }
        const latest = await refetch.current()
        if (!active() || latest.data?.kind !== 'ready' || latest.isError) return
        if (isTerminalRun(latest.data.run.status)) {
          setConnection('ended')
          return
        }
        failures =
          lastSeq.current > before || Date.now() - started >= 5_000
            ? 0
            : failures + 1
      } catch (error) {
        if (!active() || attempt.signal.aborted) return
        if (
          error instanceof AgentRunApiError &&
          [401, 403, 404].includes(error.status ?? 0)
        ) {
          client.setQueryData<RunReadResult>(queryKey, { kind: 'unavailable' })
          setEvents([])
          setConnection('stopped')
          return
        }
        failures += 1
        const latest = await refetch.current()
        if (!active() || latest.data?.kind !== 'ready' || latest.isError) return
      }
      if (!active()) return
      if (failures >= 5) {
        setConnection('stopped')
        return
      }
      setConnection('reconnecting')
      timer = setTimeout(
        () => {
          void connect()
        },
        Math.min(8_000, 500 * 2 ** failures)
      )
    }
    const resume = () => {
      if (document.visibilityState === 'hidden') {
        controller?.abort()
        clearTimeout(timer)
        setConnection('stopped')
        return
      }
      void refetch.current().then((latest) => {
        if (!active() || latest.data?.kind !== 'ready' || latest.isError) return
        failures = 0
        clearTimeout(timer)
        void connect()
      })
    }
    document.addEventListener('visibilitychange', resume)
    void connect()
    return () => {
      alive = false
      controller?.abort()
      clearTimeout(timer)
      clearTimeout(refreshTimer)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [mayObserve, workspaceId, runId, session, reconnect, client, queryKey])

  const verified =
    identityMatches &&
    query.isFetchedAfterMount &&
    query.fetchStatus === 'idle' &&
    !query.isError
  return {
    query,
    valid,
    unavailable:
      !identityMatches || !valid || query.data?.kind === 'unavailable',
    oversized: verified && query.data?.kind === 'oversized',
    run: verified && query.data?.kind === 'ready' ? query.data.run : undefined,
    events: verified ? events : [],
    connection,
    cursorReset,
    trimmed,
    refresh: () => {
      setReconnect((value) => value + 1)
      void query.refetch()
    },
  }
}
