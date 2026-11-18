import {
  CancelledError,
  useInfiniteQuery,
  useQueries,
} from '@tanstack/react-query'

import { isCurrentWorkspaceWriteSession } from '@/features/agent-platform/lib/workspace-write-transport'
import { usePersonalWorkspace } from '@/features/agent-platform/queries'
import { useRunSession } from '@/features/agent-platform/runs/hooks/use-run-observation'
import { listAgentWorkspaces } from '@/features/agent-platform/workspace-list-api'

import { listKnowledgeBases } from './api'
import type { KnowledgeBase } from './schemas'

export type KnowledgeDirectoryWorkspace = {
  id: string
  name: string
  personal: boolean
}
export type KnowledgeDirectoryEntry = {
  workspaceId: string
  workspaceName: string
  personal: boolean
  base: KnowledgeBase
}
export type KnowledgeDirectoryState = {
  entries: KnowledgeDirectoryEntry[]
  workspaces: KnowledgeDirectoryWorkspace[]
  loading: boolean
  refreshing: boolean
  failedWorkspaces: { id: string; name: string }[]
  workspaceListError: boolean
  personalError: boolean
  hasMore: boolean
  loadMore: () => void
  retry: () => void
  refresh: () => void
  personalWorkspaceId?: string
  personalReady: boolean
}

const privateDirectoryOptions = {
  staleTime: 0,
  gcTime: 0,
  retry: false,
  refetchOnMount: 'always',
  refetchOnWindowFocus: 'always',
  refetchOnReconnect: 'always',
  meta: { errorToast: false, errorRedirect: false },
} as const

/** Browse authorized metadata only. Opening the directory never creates a workspace. */
export function useKnowledgeDirectory(): KnowledgeDirectoryState {
  const session = useRunSession()
  const personal = usePersonalWorkspace()
  const teams = useInfiniteQuery({
    ...privateDirectoryOptions,
    queryKey: [
      'knowledge-directory',
      session?.userId,
      session?.sessionId,
      'workspaces',
    ],
    enabled: Boolean(session),
    initialPageParam: 1,
    queryFn: async ({ signal, pageParam }) => {
      if (
        !session ||
        signal.aborted ||
        !isCurrentWorkspaceWriteSession(session)
      ) {
        throw new CancelledError({ silent: true })
      }
      const page = await listAgentWorkspaces(
        { page: pageParam, page_size: 20, sort: 'id:asc', q: '' },
        signal
      )
      if (signal.aborted || !isCurrentWorkspaceWriteSession(session)) {
        throw new CancelledError({ silent: true })
      }
      return page
    },
    getNextPageParam: (page) =>
      page.items.length > 0 && page.page * page.page_size < page.total
        ? page.page + 1
        : undefined,
  })
  const personalReady = personal.query.data?.kind === 'ready'
  const owner =
    personal.query.data?.kind === 'ready'
      ? personal.query.data.workspace
      : undefined
  const personalWorkspaceId = owner?.workspace_id ?? undefined
  const workspaces = new Map<string, KnowledgeDirectoryWorkspace>()
  if (personalWorkspaceId && owner) {
    workspaces.set(personalWorkspaceId, {
      id: personalWorkspaceId,
      name: owner.name,
      personal: true,
    })
  }
  if (teams.isSuccess) {
    for (const page of teams.data.pages) {
      for (const workspace of page.items) {
        if (
          workspace.status !== 'active' ||
          !workspace.effective_permissions.includes('agent:read') ||
          workspaces.has(workspace.id)
        ) {
          continue
        }
        workspaces.set(workspace.id, {
          id: workspace.id,
          name: workspace.name,
          personal: workspace.personal === true,
        })
      }
    }
  }
  const available = [...workspaces.values()]
  const bases = useQueries({
    queries: available.map((workspace) => ({
      ...privateDirectoryOptions,
      queryKey: [
        'knowledge',
        session?.userId,
        session?.sessionId,
        workspace.id,
        'bases',
      ],
      enabled: Boolean(session),
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        if (
          !session ||
          signal.aborted ||
          !isCurrentWorkspaceWriteSession(session)
        ) {
          throw new CancelledError({ silent: true })
        }
        const result = await listKnowledgeBases(workspace.id, signal)
        if (signal.aborted || !isCurrentWorkspaceWriteSession(session)) {
          throw new CancelledError({ silent: true })
        }
        return result
      },
    })),
  })
  const refresh = () => {
    void personal.query.refetch()
    void teams.refetch()
    for (const query of bases) void query.refetch()
  }
  return {
    entries: available.flatMap((workspace, index) =>
      bases[index].isSuccess
        ? (bases[index].data?.items ?? []).map((base) => ({
            workspaceId: workspace.id,
            workspaceName: workspace.name,
            personal: workspace.personal,
            base,
          }))
        : []
    ),
    workspaces: available,
    loading:
      personal.query.isPending ||
      teams.isPending ||
      bases.some((query) => query.isPending),
    refreshing:
      personal.query.isFetching ||
      teams.isFetching ||
      bases.some((query) => query.isFetching),
    failedWorkspaces: available
      .filter((_workspace, index) => bases[index].isError)
      .map(({ id, name }) => ({ id, name })),
    workspaceListError: teams.isError,
    personalError:
      personal.query.isError ||
      personal.query.data?.kind === 'error' ||
      personal.query.data?.kind === 'auth-required',
    hasMore: teams.hasNextPage,
    loadMore: () => {
      if (!teams.isFetching && teams.hasNextPage) void teams.fetchNextPage()
    },
    retry: refresh,
    refresh,
    personalWorkspaceId,
    personalReady,
  }
}
