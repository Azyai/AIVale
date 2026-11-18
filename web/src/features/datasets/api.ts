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
import {
  CanceledError,
  isAxiosError,
  isCancel,
  type AxiosRequestConfig,
} from 'axios'
import { t } from 'i18next'
import { z } from 'zod'

import {
  workspaceIdSchema,
  workspaceReadResponseSchema,
} from '@/features/agent-platform/lib/workspace-read-transport'
import {
  assertWorkspaceWriteSession,
  workspaceWriteReceiptHeadersMatch,
  type WorkspaceWriteSession,
} from '@/features/agent-platform/lib/workspace-write-transport'
import { api, getFreshAuthHeaders } from '@/lib/api'
import { safeServerErrorMessage } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import {
  datasetFormSchema,
  datasetPageSchema,
  datasetSchema,
  versionDetailSchema,
  versionPageSchema,
  versionSchema,
  type DatasetFormValues,
  type DatasetSearch,
} from './schemas'

const messages: Record<string, string> = {
  DS_INVALID_FILE:
    'The file could not be parsed. Check its encoding and structure.',
  DS_FILE_TOO_LARGE: 'The file exceeds the 2 MiB limit.',
  DS_LIMIT_EXCEEDED: 'The dataset storage or version limit has been reached.',
  DS_REVISION_CONFLICT: 'This dataset changed. Refresh before trying again.',
  DS_IDEMPOTENCY_CONFLICT:
    'This request conflicts with an earlier attempt. Refresh before trying again.',
  AG_PERMISSION_DENIED: 'You no longer have permission for this workspace.',
  AG_AUTH_REQUIRED: 'Sign in again to continue.',
  AG_RESOURCE_NOT_FOUND: 'The dataset or version is no longer available.',
}
export class DatasetApiError extends Error {
  readonly [safeServerErrorMessage] = true
  constructor(
    readonly code: string,
    readonly status?: number,
    readonly fields: readonly string[] = [],
    readonly retryable = false
  ) {
    super(t(messages[code] ?? 'The dataset request failed. Please try again.'))
  }
}
const makeError = (
  code: string,
  status?: number,
  paths: readonly unknown[] = [],
  retryable?: boolean
) =>
  new DatasetApiError(
    code,
    status,
    paths.filter((path): path is string => typeof path === 'string'),
    retryable
  )
const errorSchema = z.object({
  success: z.literal(false),
  code: z.string(),
  data: z.object({
    field_errors: z.array(z.object({ path: z.string() })),
    retryable: z.boolean(),
  }),
})

function collection(workspaceId: string): string {
  if (!workspaceIdSchema.safeParse(workspaceId).success) {
    throw makeError('AG_INVALID_ARGUMENT', 400)
  }
  return `/api/data/workspaces/${workspaceId}/datasets`
}
function item(workspaceId: string, datasetId: string): string {
  if (!workspaceIdSchema.safeParse(datasetId).success) {
    throw makeError('AG_INVALID_ARGUMENT', 400)
  }
  return `${collection(workspaceId)}/${datasetId}`
}
function versionPath(
  workspaceId: string,
  datasetId: string,
  versionId: string
): string {
  if (!workspaceIdSchema.safeParse(versionId).success) {
    throw makeError('AG_INVALID_ARGUMENT', 400)
  }
  return `${item(workspaceId, datasetId)}/versions/${versionId}`
}

/** The dataset wire protocol adds DS errors, multipart files and DELETE bodies.
 * Reuse the workspace session fence and receipt checks for all write variants. */
async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  options: {
    signal?: AbortSignal
    params?: Record<string, string | number>
    method?: 'get' | 'post' | 'patch' | 'delete'
    body?: Record<string, unknown> | FormData
    session?: WorkspaceWriteSession
    key?: string
    onProgress?: (percent: number) => void
  } = {}
): Promise<T> {
  const method = options.method ?? 'get'
  const session = options.session
  if (options.signal?.aborted) throw new CanceledError()
  try {
    if (session) {
      assertWorkspaceWriteSession(session, options.signal, makeError)
      await getFreshAuthHeaders()
      assertWorkspaceWriteSession(session, options.signal, makeError)
    }
    const multipart = options.body instanceof FormData
    const config: AxiosRequestConfig = {
      method,
      url: path,
      params: options.params,
      signal: options.signal,
      data: options.body,
      skipErrorHandler: true,
      skipAuthRefresh: Boolean(session),
      headers: {
        ...(options.key ? { 'Idempotency-Key': options.key } : {}),
        ...(!multipart && method !== 'get'
          ? { 'Content-Type': 'application/json' }
          : {}),
      },
      ...(session
        ? {
            transformRequest: [
              (data: unknown, headers) => {
                assertWorkspaceWriteSession(session, options.signal, makeError)
                headers.set(
                  'Authorization',
                  `Bearer ${useAuthStore.getState().auth.accessToken}`
                )
                if (multipart) {
                  headers.delete('Content-Type')
                  return data
                }
                return JSON.stringify(data)
              },
            ],
          }
        : {}),
      onUploadProgress: (event) =>
        options.onProgress?.(
          event.total
            ? Math.min(100, Math.round((event.loaded / event.total) * 100))
            : 0
        ),
    }
    const response = await api.request<unknown>(config)
    if (session) assertWorkspaceWriteSession(session, options.signal, makeError)
    const result = workspaceReadResponseSchema(schema).safeParse(response.data)
    if (
      ![200, 201].includes(response.status) ||
      !result.success ||
      !workspaceWriteReceiptHeadersMatch(
        response.headers,
        result.data.request_id
      )
    ) {
      throw makeError('INVALID_RESPONSE', response.status)
    }
    return result.data.data
  } catch (error) {
    if (session) assertWorkspaceWriteSession(session, options.signal, makeError)
    if (isCancel(error)) throw new CanceledError()
    if (error instanceof DatasetApiError) throw error
    const response = isAxiosError<unknown>(error) ? error.response : undefined
    const parsed = errorSchema.safeParse(response?.data)
    if (parsed.success) {
      throw makeError(
        parsed.data.code,
        response?.status,
        parsed.data.data.field_errors.map((field) => field.path),
        parsed.data.data.retryable
      )
    }
    throw makeError(
      'REQUEST_FAILED',
      response?.status,
      [],
      !response || response.status >= 500
    )
  }
}

export function listDatasets(
  workspaceId: string,
  search: Pick<DatasetSearch, 'page' | 'page_size' | 'q'>,
  signal?: AbortSignal
) {
  return request(collection(workspaceId), datasetPageSchema, {
    signal,
    params: { page: search.page, page_size: search.page_size, q: search.q },
  })
}
export function getDataset(
  workspaceId: string,
  datasetId: string,
  signal?: AbortSignal
) {
  return request(item(workspaceId, datasetId), datasetSchema, { signal })
}
export function listDatasetVersions(
  workspaceId: string,
  datasetId: string,
  signal?: AbortSignal
) {
  return request(
    `${item(workspaceId, datasetId)}/versions`,
    versionPageSchema,
    { signal }
  )
}
export function getDatasetVersion(
  workspaceId: string,
  datasetId: string,
  versionId: string,
  signal?: AbortSignal
) {
  return request(
    versionPath(workspaceId, datasetId, versionId),
    versionDetailSchema,
    { signal }
  )
}
export function saveDataset(options: {
  workspaceId: string
  datasetId?: string
  values: DatasetFormValues
  revision?: number
  key: string
  session: WorkspaceWriteSession
  signal: AbortSignal
}) {
  const values = datasetFormSchema.parse(options.values)
  return request(
    options.datasetId
      ? item(options.workspaceId, options.datasetId)
      : collection(options.workspaceId),
    datasetSchema,
    {
      method: options.datasetId ? 'patch' : 'post',
      body: options.datasetId
        ? { ...values, expected_revision: options.revision }
        : values,
      key: options.key,
      session: options.session,
      signal: options.signal,
    }
  )
}
export async function deleteDataset(options: {
  workspaceId: string
  datasetId: string
  revision: number
  session: WorkspaceWriteSession
  signal: AbortSignal
}) {
  await request(
    item(options.workspaceId, options.datasetId),
    z.object({ id: workspaceIdSchema, deleted: z.literal(true) }),
    {
      method: 'delete',
      body: { expected_revision: options.revision },
      session: options.session,
      signal: options.signal,
    }
  )
}
export async function uploadDatasetVersion(options: {
  workspaceId: string
  datasetId: string
  revision: number
  file: File
  key: string
  session: WorkspaceWriteSession
  signal: AbortSignal
  onProgress: (percent: number) => void
}) {
  const body = new FormData()
  body.append('file', options.file)
  body.append('expected_revision', String(options.revision))
  const result = await request(
    `${item(options.workspaceId, options.datasetId)}/versions`,
    z.object({ dataset: datasetSchema, version: versionSchema }),
    {
      method: 'post',
      body,
      key: options.key,
      session: options.session,
      signal: options.signal,
      onProgress: options.onProgress,
    }
  )
  return result.version
}
export async function downloadDatasetVersion(
  workspaceId: string,
  datasetId: string,
  versionId: string,
  signal?: AbortSignal
): Promise<Blob> {
  const response = await api.get<Blob>(
    `${versionPath(workspaceId, datasetId, versionId)}/download`,
    { responseType: 'blob', signal, skipErrorHandler: true }
  )
  return response.data
}
