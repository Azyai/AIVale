import { CancelledError, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { useWorkspaceWriteAttempt } from '../hooks/use-workspace-write-attempt'
import { AgentWorkspaceReadError } from '../lib/workspace-read-transport'
import {
  AgentWorkspaceWriteError,
  isCurrentWorkspaceWriteSession,
  type WorkspaceWriteSession,
} from '../lib/workspace-write-transport'

export type MCPScope = {
  workspaceId: string
  session: WorkspaceWriteSession
  enabled: boolean
  onDenied: () => void
}
export type MCPFailure = { code: string; status?: number }
export type MCPOutcome<T> =
  | { kind: 'success'; data: T }
  | { kind: 'failure'; failure: MCPFailure }
  | { kind: 'ignored' }
export function isRejectedCall(failure: MCPFailure) {
  return (
    (failure.status === 400 && failure.code === 'AG_INVALID_ARGUMENT') ||
    (failure.status === 409 && failure.code === 'AG_DRAFT_REVISION_CONFLICT') ||
    (failure.status === 422 && failure.code === 'AG_TOOL_SCHEMA_CHANGED') ||
    (failure.status === 429 && failure.code === 'AG_CONCURRENCY_LIMIT')
  )
}
export function failureMessage(failure: MCPFailure) {
  const messages: Record<string, string> = {
    AG_INVALID_ARGUMENT:
      'The server rejected these fields. Check the input against the tool schema before confirming again.',
    AG_TOOL_SCHEMA_CHANGED:
      'The tool schema changed. Refresh the tool, check your arguments and confirm again.',
    AG_DRAFT_REVISION_CONFLICT:
      'The connection or tool version changed. Refresh, review your input and confirm again.',
    AG_CONCURRENCY_LIMIT:
      'This workspace already has four calls in progress. Wait for a call to finish, then confirm again.',
    AG_MCP_EGRESS_BLOCKED:
      'This server address is not allowed. Ask the deployment administrator to approve the endpoint.',
    AG_MCP_AUTHENTICATION_FAILED:
      'The server rejected this credential. Check its type, allowed host and current value in Credentials.',
    AG_MCP_PROTOCOL_UNSUPPORTED:
      'This server does not support the selected MCP HTTP protocol.',
    AG_MCP_DISCOVERY_INVALID:
      'The server returned an invalid or incomplete tool catalog. The previous catalog has been kept.',
    AG_TOOL_UPSTREAM_ERROR:
      'The remote server could not complete the operation. Check the connection before trying again.',
    AG_STEP_TIMEOUT:
      'The server did not respond within the time limit. Check call history before starting another call.',
  }
  return (
    messages[failure.code] ??
    'The change was not confirmed. Refresh the connection before trying again.'
  )
}
export function isAccessDenied(error: unknown) {
  return (
    (error instanceof AgentWorkspaceReadError ||
      error instanceof AgentWorkspaceWriteError) &&
    [401, 403, 404].includes(error.status ?? 0)
  )
}
export function useMCPQuery<T>(
  scope: MCPScope,
  key: readonly unknown[],
  fetcher: (signal: AbortSignal) => Promise<T>,
  enabled = true,
  interval: number | false | ((data: T | undefined) => number | false) = false,
  keepPrevious = false
) {
  const query = useQuery<T>({
    queryKey: [
      'agent-platform',
      'mcp',
      scope.session.userId,
      scope.session.sessionId,
      scope.workspaceId,
      ...key,
    ],
    enabled: scope.enabled && enabled,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    placeholderData: keepPrevious ? (previous) => previous : undefined,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    refetchInterval:
      typeof interval === 'function'
        ? (state) => interval(state.state.data)
        : interval,
    refetchIntervalInBackground: false,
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
  const denied = isAccessDenied(query.error)
  const onDenied = scope.onDenied
  useEffect(() => {
    if (denied) onDenied()
  }, [denied, onDenied])
  return {
    ...query,
    live:
      scope.enabled &&
      !query.isPlaceholderData &&
      query.isFetchedAfterMount &&
      query.isSuccess &&
      query.fetchStatus === 'idle',
    denied,
  }
}
export function useMCPAction(scope: MCPScope) {
  const attempt = useWorkspaceWriteAttempt(scope.session)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<MCPFailure>()
  return {
    busy,
    error,
    async execute<T>(
      action: (signal: AbortSignal) => Promise<T>
    ): Promise<MCPOutcome<T>> {
      if (!scope.enabled) return { kind: 'ignored' }
      const controller = attempt.begin()
      if (!controller) return { kind: 'ignored' }
      setBusy(true)
      setError(undefined)
      try {
        const result = await action(controller.signal)
        if (attempt.current(controller)) {
          return { kind: 'success', data: result }
        }
      } catch (failure) {
        if (attempt.current(controller)) {
          const problem =
            failure instanceof AgentWorkspaceWriteError
              ? { code: failure.code, status: failure.status }
              : { code: 'REQUEST_FAILED' }
          setError(problem)
          if (isAccessDenied(failure)) scope.onDenied()
          return { kind: 'failure', failure: problem }
        }
      } finally {
        if (attempt.current(controller)) setBusy(false)
        attempt.finish(controller)
      }
      return { kind: 'ignored' }
    },
  }
}
