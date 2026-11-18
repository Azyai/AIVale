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
import { CanceledError } from 'axios'
import type { z } from 'zod'

import {
  AgentWorkspaceReadError,
  fetchWorkspaceRead,
  workspaceIdSchema,
  workspaceReadResponseSchema,
} from '../lib/workspace-read-transport'
import {
  AgentWorkspaceWriteError,
  sendWorkspaceWrite,
  workspaceWriteReceiptExpiry,
  workspaceWriteReceiptHeadersMatch,
  type WorkspaceWriteSession,
  type WorkspaceWriteErrorCode,
} from '../lib/workspace-write-transport'
import {
  credentialChangeSchemas,
  credentialCreateSchema,
  credentialMetadataSchema,
  credentialPageSchema,
  credentialRevokeSchema,
  credentialSearchSchema,
  type Credential,
  type CredentialAction,
  type CredentialCreate,
  type CredentialSearch,
} from './schemas'

export class CredentialApiError extends AgentWorkspaceWriteError<string> {
  readonly name = 'CredentialApiError'
}
class CredentialReadError extends AgentWorkspaceReadError {}
const makeError = (
  code: WorkspaceWriteErrorCode,
  status?: number,
  _paths?: readonly unknown[],
  retryable = false
) => new CredentialApiError(code, status, [], retryable)
function collection(workspaceId: string) {
  if (!workspaceIdSchema.safeParse(workspaceId).success) {
    throw makeError('AG_INVALID_ARGUMENT', 400)
  }
  return `/api/agent-platform/workspaces/${workspaceId}/credentials`
}
export async function listCredentials(
  workspaceId: string,
  search: CredentialSearch,
  signal?: AbortSignal
) {
  const filters = credentialSearchSchema.parse(search)
  if (
    filters.page !== search.page ||
    filters.page_size !== search.page_size ||
    filters.type !== search.type ||
    filters.status !== search.status
  ) {
    throw makeError('AG_INVALID_ARGUMENT', 400)
  }
  try {
    const response = await fetchWorkspaceRead(collection(workspaceId), {
      ErrorType: CredentialReadError,
      signal,
      params: {
        page: search.page,
        page_size: search.page_size,
        ...(search.type ? { type: search.type } : {}),
        ...(search.status ? { status: search.status } : {}),
      },
    })
    const result = workspaceReadResponseSchema(credentialPageSchema).safeParse(
      response.data
    )
    if (
      !result.success ||
      response.status !== 200 ||
      !workspaceWriteReceiptHeadersMatch(
        response.headers,
        result.data.request_id
      )
    ) {
      throw makeError('INVALID_RESPONSE', response.status)
    }
    const page = result.data.data
    if (
      page.page !== search.page ||
      page.page_size !== search.page_size ||
      page.items.length > page.page_size ||
      page.total < page.items.length ||
      new Set(page.items.map((item) => item.id)).size !== page.items.length ||
      page.items.some(
        (item) =>
          (search.type && item.kind !== search.type) ||
          (search.status && item.status !== search.status)
      )
    ) {
      throw makeError('INVALID_RESPONSE', response.status)
    }
    return page
  } catch (error) {
    if (error instanceof CredentialReadError) {
      throw makeError(error.code, error.status)
    }
    throw error
  }
}
export async function createCredential(
  workspaceId: string,
  input: CredentialCreate,
  key: string,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) {
  const parsed = credentialCreateSchema.safeParse(input)
  if (!parsed.success || !/^[\x21-\x7e]{16,128}$/.test(key)) {
    throw makeError('AG_INVALID_ARGUMENT', 400)
  }
  const response = await sendWorkspaceWrite({
    method: 'post',
    path: collection(workspaceId),
    body: parsed.data,
    session,
    signal,
    headers: { 'Idempotency-Key': key },
    makeError,
  })
  if (signal?.aborted) throw new CanceledError()
  const result = workspaceReadResponseSchema(
    credentialMetadataSchema
  ).safeParse(response.data)
  if (
    !result.success ||
    response.status !== 201 ||
    !workspaceWriteReceiptHeadersMatch(
      response.headers,
      result.data.request_id
    ) ||
    !Number.isSafeInteger(workspaceWriteReceiptExpiry(response.headers))
  ) {
    throw makeError('INVALID_RESPONSE', response.status, [], true)
  }
  const saved = result.data.data
  if (
    saved.name !== parsed.data.name ||
    saved.kind !== parsed.data.kind ||
    saved.status !== 'active' ||
    saved.revision !== 1 ||
    saved.secret_version !== 1 ||
    saved.expires_at !== (parsed.data.expires_at ?? null) ||
    JSON.stringify(saved.allowed_hosts) !==
      JSON.stringify(parsed.data.allowed_hosts)
  ) {
    throw makeError('INVALID_RESPONSE', response.status, [], true)
  }
  return saved
}
export async function changeCredential(
  workspaceId: string,
  original: Credential,
  action: CredentialAction,
  input: Record<string, unknown>,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) {
  if (
    !credentialMetadataSchema.safeParse(original).success ||
    !Object.hasOwn(credentialChangeSchemas, action)
  ) {
    throw makeError('AG_INVALID_ARGUMENT', 400)
  }
  const parsed = credentialChangeSchemas[action].safeParse(input)
  if (!parsed.success || parsed.data.expected_revision !== original.revision) {
    throw makeError('AG_INVALID_ARGUMENT', 400)
  }
  const path = `${collection(workspaceId)}/${original.id}`
  const response = await sendWorkspaceWrite({
    method: action === 'edit' ? 'patch' : 'post',
    path: action === 'edit' ? path : `${path}/${action}`,
    body: parsed.data,
    session,
    signal,
    makeError,
  })
  if (signal?.aborted) throw new CanceledError()
  const schema =
    action === 'revoke' ? credentialRevokeSchema : credentialMetadataSchema
  const result = workspaceReadResponseSchema(
    schema as z.ZodType<Credential & { affected_connections?: string[] }>
  ).safeParse(response.data)
  if (
    !result.success ||
    response.status !== 200 ||
    !workspaceWriteReceiptHeadersMatch(response.headers, result.data.request_id)
  ) {
    throw makeError('INVALID_RESPONSE', response.status)
  }
  const saved = result.data.data
  if (
    saved.id !== original.id ||
    saved.kind !== original.kind ||
    saved.created_at !== original.created_at ||
    saved.expires_at !== original.expires_at ||
    saved.revision !== original.revision + 1 ||
    saved.secret_version !==
      original.secret_version + (action === 'rotate' ? 1 : 0) ||
    saved.status !== (action === 'revoke' ? 'revoked' : 'active') ||
    (action !== 'edit' &&
      (saved.name !== original.name ||
        JSON.stringify(saved.allowed_hosts) !==
          JSON.stringify(original.allowed_hosts))) ||
    (action === 'edit' &&
      (('name' in parsed.data && saved.name !== parsed.data.name) ||
        ('allowed_hosts' in parsed.data &&
          JSON.stringify(saved.allowed_hosts) !==
            JSON.stringify(parsed.data.allowed_hosts))))
  ) {
    throw makeError('INVALID_RESPONSE', response.status)
  }
  return saved
}
