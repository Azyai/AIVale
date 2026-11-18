import { CancelledError, useMutation, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { useWorkspaceWriteAttempt } from '@/features/agent-platform/hooks/use-workspace-write-attempt'
import { AgentWorkspaceReadError } from '@/features/agent-platform/lib/workspace-read-transport'
import {
  AgentWorkspaceWriteError,
  isCurrentWorkspaceWriteSession,
  type WorkspaceWriteSession,
} from '@/features/agent-platform/lib/workspace-write-transport'
import { handleServerError } from '@/lib/handle-server-error'

import { knowledgeErrorMessage } from './error-message'

export type KnowledgeScope = {
  workspaceId: string
  session: WorkspaceWriteSession
  enabled: boolean
  canWrite: boolean
  onDenied: () => void
}
export function knowledgeAccessDenied(error: unknown): boolean {
  return (
    (error instanceof AgentWorkspaceReadError ||
      error instanceof AgentWorkspaceWriteError) &&
    [401, 403, 404].includes(error.status ?? 0)
  )
}
export function useKnowledgeQuery<T>(
  scope: KnowledgeScope,
  key: readonly unknown[],
  fetcher: (signal: AbortSignal) => Promise<T>,
  enabled = true
) {
  const query = useQuery({
    queryKey: [
      'knowledge',
      scope.session.userId,
      scope.session.sessionId,
      scope.workspaceId,
      ...key,
    ],
    enabled: scope.enabled && enabled,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    meta: { errorToast: false, errorRedirect: false },
    queryFn: async ({ signal }) => {
      if (signal.aborted || !isCurrentWorkspaceWriteSession(scope.session)) {
        throw new CancelledError({ silent: true })
      }
      const result = await fetcher(signal)
      if (signal.aborted || !isCurrentWorkspaceWriteSession(scope.session)) {
        throw new CancelledError({ silent: true })
      }
      return result
    },
  })
  const denied = knowledgeAccessDenied(query.error)
  const onDenied = scope.onDenied
  useEffect(() => {
    if (denied) onDenied()
  }, [denied, onDenied])
  return {
    ...query,
    denied,
    live:
      scope.enabled &&
      query.isFetchedAfterMount &&
      query.isSuccess &&
      query.fetchStatus === 'idle',
  }
}
export function useKnowledgeAction<T, Input>(
  scope: KnowledgeScope,
  action: (input: Input, signal: AbortSignal) => Promise<T>,
  onSuccess: (result: T) => void
) {
  const { t } = useTranslation()
  const attempt = useWorkspaceWriteAttempt(scope.session)
  return useMutation({
    mutationFn: async (input: Input) => {
      if (!scope.enabled || !scope.canWrite) {
        throw new CancelledError({ silent: true })
      }
      const controller = attempt.begin()
      if (!controller) throw new CancelledError({ silent: true })
      try {
        const result = await action(input, controller.signal)
        if (!attempt.current(controller)) {
          throw new CancelledError({ silent: true })
        }
        return result
      } catch (error) {
        if (!attempt.current(controller)) {
          throw new CancelledError({ silent: true })
        }
        throw error
      } finally {
        attempt.finish(controller)
      }
    },
    onSuccess,
    onError: (error) => {
      if (error instanceof CancelledError) return
      if (knowledgeAccessDenied(error)) scope.onDenied()
      handleServerError(error, undefined, {
        title: t(knowledgeErrorMessage(error)),
      })
    },
  })
}
