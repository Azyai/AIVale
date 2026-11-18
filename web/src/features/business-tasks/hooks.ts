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
import { randomUUID } from '@/lib/random-id'
import {
  CancelledError,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  isCurrentWorkspaceWriteSession,
  type WorkspaceWriteSession,
} from '@/features/agent-platform/business-hall'
import { handleServerError } from '@/lib/handle-server-error'

import {
  BusinessTaskWriteError,
  getBusinessCapabilities,
  writeBusinessTask,
} from './api'
import type { TaskAction, TaskReceipt, TaskWrite } from './schemas'

export function useTaskActionLabels(): Record<TaskAction | 'create', string> {
  const { t } = useTranslation()
  return {
    create: t('Create draft'),
    edit: t('Edit draft'),
    publish: t('Publish task'),
    apply: t('Apply to task'),
    withdraw: t('Withdraw application'),
    assign: t('Select assignee'),
    start: t('Start work'),
    deliver: t('Submit delivery'),
    reject: t('Return for changes'),
    accept: t('Accept delivery'),
    cancel: t('Cancel task'),
  }
}

export const businessTaskQueryOptions = {
  staleTime: 0,
  gcTime: 0,
  retry: false,
  refetchOnMount: 'always',
  refetchOnWindowFocus: 'always',
  refetchOnReconnect: 'always',
  meta: { errorToast: false, errorRedirect: false },
} as const

export function useBusinessCapabilities() {
  return useQuery({
    ...businessTaskQueryOptions,
    queryKey: ['business-capabilities'],
    queryFn: ({ signal }) => getBusinessCapabilities(signal),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  })
}

export function useBusinessTaskQuery<T>(props: {
  workspaceId: string
  session: WorkspaceWriteSession
  queryKey: readonly unknown[]
  read: (signal: AbortSignal) => Promise<T>
}) {
  return useQuery({
    ...businessTaskQueryOptions,
    queryKey: [
      'business-tasks',
      props.session.userId,
      props.session.sessionId,
      props.workspaceId,
      ...props.queryKey,
    ],
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    queryFn: async ({ signal }) => {
      if (signal.aborted || !isCurrentWorkspaceWriteSession(props.session)) {
        throw new CancelledError({ silent: true })
      }
      const result = await props.read(signal)
      if (signal.aborted || !isCurrentWorkspaceWriteSession(props.session)) {
        throw new CancelledError({ silent: true })
      }
      return result
    },
  })
}

/** An uncertain request keeps its body and key until the user explicitly retries it. */
export function useBusinessTaskWrite(props: {
  workspaceId: string
  session: WorkspaceWriteSession
  onSuccess: (receipt: TaskReceipt) => void
  onAccessLost?: () => void
}) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [unconfirmed, setUnconfirmed] = useState<TaskWrite>()
  const inFlight = useRef(false)
  const mutation = useMutation({
    retry: false,
    networkMode: 'always',
    meta: { errorToast: false, errorRedirect: false },
    mutationFn: (request: TaskWrite) =>
      writeBusinessTask(props.workspaceId, props.session, request),
    onSuccess: (receipt) => {
      setUnconfirmed(undefined)
      if (!isCurrentWorkspaceWriteSession(props.session)) return
      void client.invalidateQueries({
        queryKey: [
          'business-tasks',
          props.session.userId,
          props.session.sessionId,
          props.workspaceId,
        ],
      })
      props.onSuccess(receipt)
    },
    onError: (error, request) => {
      if (!isCurrentWorkspaceWriteSession(props.session)) return
      if (error instanceof BusinessTaskWriteError) {
        if ([401, 403, 404].includes(error.status ?? 0)) props.onAccessLost?.()
        if (error.status === 409) {
          void client.invalidateQueries({
            queryKey: [
              'business-tasks',
              props.session.userId,
              props.session.sessionId,
              props.workspaceId,
            ],
          })
        }
        if (
          error.code === 'INVALID_RESPONSE' ||
          error.code === 'REQUEST_FAILED' ||
          error.code === 'AG_REQUEST_IN_PROGRESS' ||
          (error.status ?? 0) >= 500
        ) {
          setUnconfirmed(request)
        } else {
          setUnconfirmed(undefined)
        }
      }
      handleServerError(error, undefined, {
        title: t('Unable to update this task. Your input has been kept.'),
      })
    },
    onSettled: () => {
      inFlight.current = false
    },
  })
  const submit = (request: Omit<TaskWrite, 'key'>) => {
    if (
      inFlight.current ||
      unconfirmed ||
      !isCurrentWorkspaceWriteSession(props.session)
    ) {
      return
    }
    inFlight.current = true
    mutation.mutate({ ...request, key: randomUUID() })
  }
  const retry = () => {
    if (
      inFlight.current ||
      !unconfirmed ||
      !isCurrentWorkspaceWriteSession(props.session)
    ) {
      return
    }
    inFlight.current = true
    mutation.mutate(unconfirmed)
  }
  return {
    ...mutation,
    submit,
    retry,
    unconfirmed,
    locked: mutation.isPending || Boolean(unconfirmed),
  }
}
