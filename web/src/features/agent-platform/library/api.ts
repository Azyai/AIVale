import type { AxiosResponse } from 'axios'
import { t } from 'i18next'
import { z } from 'zod'

import {
  AgentWorkspaceReadError,
  fetchWorkspaceRead,
  workspaceReadResponseSchema,
} from '../lib/workspace-read-transport'
import {
  AgentWorkspaceWriteError,
  sendWorkspaceWrite,
  workspaceWriteReceiptHeadersMatch,
  type WorkspaceWriteSession,
} from '../lib/workspace-write-transport'
import { resources, type ResourceKind } from './catalog'

export const resourceSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['skill', 'tool', 'mcp']),
  name: z.string(),
  description: z.string(),
  version: z.string(),
  publisher: z.string(),
  source: z.string(),
  license: z.string(),
  content: z.string(),
  instruction: z.string().optional(),
  origin: z.enum(['official', 'community']),
  visibility: z.enum(['public', 'private']),
  owner_id: z.string().optional(),
  is_owner: z.boolean(),
  revision: z.number().int(),
  created_at: z.number(),
  updated_at: z.number(),
})
export type UserResource = z.infer<typeof resourceSchema>
const bounded = (max: number) =>
  z.string().refine((value) => new TextEncoder().encode(value).length <= max)
export const resourceInputSchema = z.object({
  kind: z.enum(['skill', 'tool', 'mcp']),
  name: bounded(256).refine(
    (value) => value.trim().length > 0 && [...value].length <= 128
  ),
  description: bounded(2000),
  content: bounded(32768).refine((value) => value.trim().length > 0),
  visibility: z.enum(['private', 'public']),
})
export type ResourceInput = z.infer<typeof resourceInputSchema>
export type ResourceListOptions = {
  scope?: 'public' | 'available' | 'mine'
  kind?: ResourceKind
  workspaceId?: string
  q?: string
  origin?: 'official' | 'community'
  limit?: number
  offset?: number
}
class ResourceReadError extends AgentWorkspaceReadError {}
export class ResourceWriteError extends AgentWorkspaceWriteError<string> {}
const makeError = (
  code: ConstructorParameters<typeof ResourceWriteError>[0],
  status?: number
) => new ResourceWriteError(code, status, [])
const base = '/api/agent-platform/resources'
const listSchema = z.object({
  items: z.array(resourceSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
})

function receipt<T>(
  response: Pick<AxiosResponse<unknown>, 'status' | 'headers' | 'data'>,
  schema: z.ZodType<T>
): T {
  const parsed = workspaceReadResponseSchema(schema).safeParse(response.data)
  if (
    !parsed.success ||
    ![200, 201].includes(response.status) ||
    !workspaceWriteReceiptHeadersMatch(response.headers, parsed.data.request_id)
  ) {
    throw makeError('INVALID_RESPONSE', response.status)
  }
  return parsed.data.data
}
export async function listResources(
  options: ResourceListOptions,
  signal?: AbortSignal
) {
  const params: Record<string, string | number> = {
    limit: options.limit ?? 100,
    offset: options.offset ?? 0,
  }
  if (options.kind) params.kind = options.kind
  if (options.q) params.q = options.q
  if (options.origin) params.origin = options.origin
  if (options.workspaceId) params.workspace_id = options.workspaceId
  if (options.scope !== 'public') params.scope = options.scope ?? 'available'
  // Bundled names are translated in the UI; keep search consistent with those
  // labels while the server searches and authorizes community records.
  let official: UserResource[] = []
  const localizedSearch =
    Boolean(options.q) &&
    options.scope !== 'mine' &&
    options.origin !== 'community'
  if (localizedSearch) {
    const term = (options.q ?? '').trim().toLocaleLowerCase()
    official = resources
      .filter(
        (item) =>
          (!options.kind || item.kind === options.kind) &&
          [
            item.name,
            t(item.name),
            item.description,
            t(item.description),
            item.publisher,
          ].some((value) => value.toLocaleLowerCase().includes(term))
      )
      .map((item) => ({ ...item, revision: 0, created_at: 0, updated_at: 0 }))
    params.origin = 'community'
    params.offset = Math.max(0, (options.offset ?? 0) - official.length)
    params.limit = Math.max(
      1,
      (options.limit ?? 100) -
        Math.max(
          0,
          Math.min(
            official.length - (options.offset ?? 0),
            options.limit ?? 100
          )
        )
    )
  }
  const result = receipt(
    await fetchWorkspaceRead(
      options.scope === 'public' ? `${base}/public` : base,
      { ErrorType: ResourceReadError, params, signal }
    ),
    listSchema
  )
  if (!localizedSearch) return result
  const offset = options.offset ?? 0
  const limit = options.limit ?? 100
  const items = official.slice(offset, offset + limit)
  if (options.origin !== 'official') {
    items.push(...result.items.slice(0, limit - items.length))
  }
  return {
    items,
    total: official.length + (options.origin === 'official' ? 0 : result.total),
    limit,
    offset,
  }
}
export async function saveResource(
  input: ResourceInput,
  original: UserResource | undefined,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) {
  const values = resourceInputSchema.parse(input)
  const body: Record<string, unknown> = {
    name: values.name,
    description: values.description,
    content: values.content,
    visibility: values.visibility,
  }
  if (original) body.expected_revision = original.revision
  else body.kind = values.kind
  return receipt(
    await sendWorkspaceWrite({
      method: original ? 'patch' : 'post',
      path: original ? `${base}/${encodeURIComponent(original.id)}` : base,
      body,
      session,
      signal,
      makeError,
    }),
    resourceSchema
  )
}
export async function deleteResource(
  resource: UserResource,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) {
  return receipt(
    await sendWorkspaceWrite({
      method: 'delete',
      path: `${base}/${encodeURIComponent(resource.id)}`,
      body: { expected_revision: resource.revision },
      session,
      signal,
      makeError,
    }),
    z.object({ deleted: z.literal(true) })
  )
}
