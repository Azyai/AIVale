import {
  CancelledError,
  useMutation,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { handleServerError } from '@/lib/handle-server-error'
import { useAuthStore } from '@/stores/auth-store'

import { useWorkspaceWriteAttempt } from '../hooks/use-workspace-write-attempt'
import {
  isCurrentWorkspaceWriteSession,
  type WorkspaceWriteSession,
} from '../lib/workspace-write-transport'
import { listResources, type ResourceListOptions } from './api'

export function useResourceSession(): WorkspaceWriteSession | undefined {
  const auth = useAuthStore((state) => state.auth)
  if (!auth.user || !auth.session?.sid || !auth.accessToken) return undefined
  return { userId: auth.user.id, sessionId: auth.session.sid }
}
export function useResourcePage(options: ResourceListOptions) {
  const { i18n } = useTranslation()
  const session = useResourceSession()
  const isPublic = options.scope === 'public'
  return useQuery({
    queryKey: [
      'resources',
      isPublic ? 'public' : session?.userId,
      isPublic ? undefined : session?.sessionId,
      options,
      i18n?.resolvedLanguage,
    ],
    enabled: isPublic || Boolean(session),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    meta: { errorToast: false, errorRedirect: false },
    queryFn: async ({ signal }) => {
      if (!isPublic && (!session || !isCurrentWorkspaceWriteSession(session))) {
        throw new CancelledError({ silent: true })
      }
      const result = await listResources(options, signal)
      if (
        signal.aborted ||
        (!isPublic && (!session || !isCurrentWorkspaceWriteSession(session)))
      ) {
        throw new CancelledError({ silent: true })
      }
      return result
    },
  })
}
// Selectors fetch additional pages only when the user requests them.
export function useResources(options: ResourceListOptions = {}) {
  const { i18n } = useTranslation()
  const session = useResourceSession()
  const isPublic = options.scope === 'public'
  const query = useInfiniteQuery({
    queryKey: [
      'resources',
      isPublic ? 'public' : session?.userId,
      isPublic ? undefined : session?.sessionId,
      'selector',
      options,
      i18n?.resolvedLanguage,
    ],
    initialPageParam: 0,
    enabled: isPublic || Boolean(session),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    meta: { errorToast: false, errorRedirect: false },
    queryFn: async ({ signal, pageParam }) => {
      if (!isPublic && (!session || !isCurrentWorkspaceWriteSession(session))) {
        throw new CancelledError({ silent: true })
      }
      const result = await listResources(
        { ...options, limit: 100, offset: pageParam },
        signal
      )
      if (
        signal.aborted ||
        (!isPublic && (!session || !isCurrentWorkspaceWriteSession(session)))
      ) {
        throw new CancelledError({ silent: true })
      }
      return result
    },
    getNextPageParam: (last) => {
      const next = last.offset + last.items.length
      return last.items.length > 0 && next < last.total ? next : undefined
    },
  })
  return {
    ...query,
    data:
      query.isSuccess && query.isFetchedAfterMount
        ? query.data.pages.flatMap((page) => page.items)
        : undefined,
  }
}
export function useResourceAction<T, Input>(
  session: WorkspaceWriteSession,
  action: (input: Input, signal: AbortSignal) => Promise<T>,
  onSuccess: (result: T) => void
) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const attempt = useWorkspaceWriteAttempt(session)
  return useMutation({
    mutationFn: async (input: Input) => {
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
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['resources'] })
      onSuccess(result)
    },
    onError: (error) => {
      if (error instanceof CancelledError) return
      handleServerError(error, undefined, {
        title: t(
          'Unable to save this resource. Check the content and refresh if it was changed elsewhere.'
        ),
      })
    },
  })
}
