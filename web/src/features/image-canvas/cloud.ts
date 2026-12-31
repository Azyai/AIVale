import { useMutation, useQuery, type QueryClient } from '@tanstack/react-query'
import { t } from 'i18next'
import { useEffect, useState } from 'react'
import { z } from 'zod'

import { api, getFreshAuthHeaders } from '@/lib/api'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import {
  canvasDocument,
  newBoard,
  snapshot,
  startEditing,
  type Editor,
} from './document'
import { upgradeBoard } from './graph'

const revision = z.number().int().nonnegative()
const versioned = z.object({ revision, document: canvasDocument.nullable() })
const endpoint = '/api/canvas'
export class CanvasSizeError extends Error {}

async function prepareWrite(userId: number) {
  const session = useAuthStore.getState().auth.session?.sid
  if (!session) throw new Error(t('Session expired!'))
  await getFreshAuthHeaders()
  const { auth } = useAuthStore.getState()
  if (auth.session?.sid !== session || auth.user?.id !== userId) {
    throw new Error(t('Session expired!'))
  }
  return { skipAuthRefresh: true, skipErrorHandler: true }
}

export function useCanvas(userId: number) {
  return useQuery({
    queryKey: ['image-canvas', userId],
    queryFn: async ({ signal }) => {
      const response = await api.get(endpoint, {
        signal,
        disableDuplicate: true,
      })
      const data = versioned.parse(requireServerSuccess(response.data).data)
      const first = newBoard()
      const state = data.document
        ? startEditing(
            data.document.boards.map(upgradeBoard),
            data.document.active
          )
        : startEditing([first], first.id)
      return { revision: data.revision, state, userId }
    },
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    meta: { errorToast: false },
  })
}

export function useAutoSave(
  initial: { revision: number; state: Editor; userId: number },
  state: Editor
) {
  const [saved, setSaved] = useState(initial)
  const dirty = saved.state.album !== state.album
  const { mutate, isPending, error, reset } = useMutation({
    mutationFn: async (next: Editor) => {
      const document = snapshot(next)
      if (new Blob([JSON.stringify(document)]).size > 1024 * 1024) {
        throw new CanvasSizeError(
          t('Canvas is too large to save. Remove some items and retry.')
        )
      }
      const config = await prepareWrite(initial.userId)
      const response = await api.put(
        endpoint,
        { revision: saved.revision, document },
        config
      )
      const current = revision.parse(
        requireServerSuccess(response.data).data.revision
      )
      if (current !== saved.revision + 1) {
        throw new Error(t('Canvas not saved.'))
      }
      return { revision: current, state: next, userId: initial.userId }
    },
    retry: false,
    networkMode: 'always',
    gcTime: 0,
    meta: { errorToast: false },
    onSuccess: (data) => setSaved(data),
  })
  // Serialize writes. Changes during a request are included in the next snapshot.
  useEffect(() => {
    if (!dirty || isPending || error || state.moving) return
    const timer = window.setTimeout(() => mutate(state), 450)
    return () => window.clearTimeout(timer)
  }, [state, dirty, isPending, error, mutate])
  return { dirty: dirty || isPending, error, retry: reset }
}

export function imageQuery(userId: number, asset: string) {
  return {
    queryKey: ['canvas-image', userId, asset] as const,
    queryFn: async () =>
      (
        await api.get<Blob>(`${endpoint}/assets/${asset}`, {
          responseType: 'blob',
        })
      ).data,
    staleTime: Infinity,
    gcTime: 60_000,
    retry: 1,
    meta: { errorToast: false },
  }
}

export async function storeAsset(
  client: QueryClient,
  userId: number,
  file: File,
  signal: AbortSignal
) {
  const data = new FormData()
  data.append('file', file)
  const config = await prepareWrite(userId)
  const response = await api.post(`${endpoint}/assets`, data, {
    ...config,
    signal,
  })
  signal.throwIfAborted()
  const id = z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .parse(requireServerSuccess(response.data).data.id)
  client.setQueryData(imageQuery(userId, id).queryKey, file)
  return id
}

export async function storeImage(
  client: QueryClient,
  userId: number,
  file: File,
  signal: AbortSignal
) {
  return storeAsset(client, userId, file, signal)
}
