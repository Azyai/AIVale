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
import { CancelledError, useQuery } from '@tanstack/react-query'

import {
  AgentRunApiError,
  AgentWorkspaceReadError,
  isCurrentWorkspaceWriteSession,
  useRunSession,
} from '@/features/agent-platform/business-hall'

export function useExecutionQuery<T>(
  workspaceId: string,
  key: readonly unknown[],
  read: (signal: AbortSignal) => Promise<T>,
  enabled = true
) {
  const session = useRunSession()
  const query = useQuery({
    queryKey: [
      'business-hall',
      'executions',
      session?.userId,
      session?.sessionId,
      workspaceId,
      ...key,
    ],
    enabled: !!session && enabled,
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    meta: { errorToast: false, errorRedirect: false },
    queryFn: async ({ signal }) => {
      if (
        !session ||
        signal.aborted ||
        !isCurrentWorkspaceWriteSession(session)
      ) {
        throw new CancelledError({ silent: true })
      }
      try {
        const value = await read(signal)
        if (signal.aborted || !isCurrentWorkspaceWriteSession(session)) {
          throw new CancelledError({ silent: true })
        }
        return { kind: 'ready', value } as const
      } catch (error) {
        if (signal.aborted || !isCurrentWorkspaceWriteSession(session)) {
          throw new CancelledError({ silent: true })
        }
        if (
          (error instanceof AgentWorkspaceReadError ||
            error instanceof AgentRunApiError) &&
          [401, 403, 404].includes(error.status ?? 0)
        ) {
          return { kind: 'unavailable' } as const
        }
        throw error
      }
    },
  })
  return {
    query,
    session,
    unavailable:
      !session ||
      !isCurrentWorkspaceWriteSession(session) ||
      query.data?.kind === 'unavailable',
  }
}
