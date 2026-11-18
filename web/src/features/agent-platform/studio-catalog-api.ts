import { z } from 'zod'

import { usePrivateAgentQuery } from './agents/queries'
import {
  fetchWorkspaceRead,
  workspaceIdSchema,
  workspaceReadResponseSchema,
  AgentWorkspaceReadError,
} from './lib/workspace-read-transport'
import { usePersonalWorkspace } from './queries'

export class StudioCatalogReadError extends AgentWorkspaceReadError {}

export const studioWorkspaceSchema = z.strictObject({
  id: workspaceIdSchema,
  name: z.string(),
  personal: z.boolean(),
  status: z.enum(['active', 'suspended']),
})
export type StudioWorkspace = z.infer<typeof studioWorkspaceSchema>
export const catalogWorkflowSchema = z.strictObject({
  id: workspaceIdSchema,
  workspace_id: workspaceIdSchema,
  workspace_name: z.string(),
  personal: z.boolean(),
  name: z.string(),
  description: z.string(),
  revision: z.number().int().positive(),
  published_version_id: workspaceIdSchema.nullable(),
  updated_at: z.number().int().nonnegative(),
})
export type CatalogWorkflow = z.infer<typeof catalogWorkflowSchema>
export type CatalogSearch = {
  page: number
  page_size: number
  kind: '' | 'personal' | 'team'
  q: string
  workspace_id?: string
}
function pageSchema<T extends z.ZodType>(item: T) {
  return z
    .strictObject({
      items: z.array(item).max(100),
      total: z.number().int().nonnegative(),
      page: z.number().int().positive(),
      page_size: z.number().int().positive().max(100),
    })
    .refine(
      (value) =>
        value.items.length <= value.page_size &&
        value.items.length <= value.total
    )
}
async function read<T>(
  path: string,
  schema: z.ZodType<T>,
  params: Record<string, string | number>,
  signal: AbortSignal
): Promise<T> {
  const response = await fetchWorkspaceRead(path, {
    params,
    signal,
    ErrorType: StudioCatalogReadError,
  })
  const parsed = workspaceReadResponseSchema(schema).safeParse(response.data)
  if (response.status !== 200 || !parsed.success) {
    throw new StudioCatalogReadError('INVALID_RESPONSE', response.status)
  }
  return parsed.data.data
}
export async function listWorkflowCatalog(
  search: CatalogSearch,
  signal: AbortSignal
) {
  const result = await read(
    '/api/agent-platform/workflow-catalog',
    pageSchema(catalogWorkflowSchema),
    search,
    signal
  )
  if (result.page !== search.page || result.page_size !== search.page_size) {
    throw new StudioCatalogReadError('INVALID_RESPONSE')
  }
  return result
}
export async function listStudioDirectory(signal: AbortSignal) {
  const rows: StudioWorkspace[] = []
  for (let page = 1; ; page++) {
    const result = await read(
      '/api/agent-platform/workspace-directory',
      pageSchema(studioWorkspaceSchema),
      { page, page_size: 100 },
      signal
    )
    if (result.page !== page || result.page_size !== 100) {
      throw new StudioCatalogReadError('INVALID_RESPONSE')
    }
    rows.push(...result.items)
    if (result.items.length < 100 || page * 100 >= result.total) break
  }
  return [...new Map(rows.map((row) => [row.id, row])).values()]
}
export function useStudioDirectory() {
  const personal = usePersonalWorkspace()
  const session =
    personal.scope.signedIn && personal.scope.userId && personal.scope.sessionId
      ? { userId: personal.scope.userId, sessionId: personal.scope.sessionId }
      : undefined
  const query = usePrivateAgentQuery(
    ['workspace-directory'],
    session,
    Boolean(session),
    listStudioDirectory
  )
  return {
    session,
    query,
    workspaces:
      query.data?.kind === 'ready' && !query.isError ? query.data.data : [],
  }
}
export const memberCandidateSchema = z.strictObject({
  user_id: workspaceIdSchema,
  username: z.string(),
  display_name: z.string(),
})
export type MemberCandidate = z.infer<typeof memberCandidateSchema>
export function searchWorkspaceMembers(
  workspaceId: string,
  q: string,
  signal: AbortSignal
) {
  return read(
    `/api/agent-platform/workspaces/${workspaceIdSchema.parse(workspaceId)}/member-candidates`,
    z.array(memberCandidateSchema).max(20),
    { q },
    signal
  )
}
