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
  isCurrentWorkspaceWriteSession,
  type WorkspaceWriteSession,
} from '@/features/agent-platform/lib/workspace-write-transport'

export function useDatasetQuery<T>(
  key: readonly unknown[],
  session: WorkspaceWriteSession | undefined,
  enabled: boolean,
  fetcher: (signal: AbortSignal) => Promise<T>
) {
  return useQuery({
    queryKey: ['datasets', session?.userId, session?.sessionId, ...key],
    enabled: Boolean(session && enabled),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    meta: { errorToast: false, errorRedirect: false },
    queryFn: async ({ signal }) => {
      if (
        !session ||
        signal.aborted ||
        !isCurrentWorkspaceWriteSession(session)
      ) {
        throw new CancelledError({ silent: true })
      }
      const data = await fetcher(signal)
      if (signal.aborted || !isCurrentWorkspaceWriteSession(session)) {
        throw new CancelledError({ silent: true })
      }
      return data
    },
  })
}
