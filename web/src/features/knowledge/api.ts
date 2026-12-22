import type { AxiosResponse } from 'axios'
import { z } from 'zod'

import {
  AgentWorkspaceReadError,
  fetchWorkspaceRead,
  workspaceIdSchema,
  workspaceReadResponseSchema,
} from '@/features/agent-platform/lib/workspace-read-transport'
import {
  AgentWorkspaceWriteError,
  sendWorkspaceWrite,
  workspaceWriteReceiptHeadersMatch,
  type WorkspaceWriteErrorFactory,
  type WorkspaceWriteSession,
} from '@/features/agent-platform/lib/workspace-write-transport'

import {
  isKnowledgeErrorField,
  type KnowledgeErrorField,
} from './error-message'
import {
  documentDetailSchema,
  knowledgeBaseInputSchema,
  knowledgeBaseSchema,
  knowledgeDocumentSchema,
  knowledgePreviewSchema,
  knowledgeSearchSchema,
  splitOptionsSchema,
  type KnowledgeBase,
  type KnowledgeBaseInput,
  type KnowledgeDocument,
  type SplitOptions,
} from './schemas'

export class KnowledgeReadError extends AgentWorkspaceReadError {}
export class KnowledgeWriteError extends AgentWorkspaceWriteError<KnowledgeErrorField> {}
const makeError: WorkspaceWriteErrorFactory = (
  code,
  status,
  fields,
  retryable
) =>
  new KnowledgeWriteError(
    code,
    status,
    fields?.filter(isKnowledgeErrorField),
    retryable
  )
const base = (workspaceId: string) =>
  `/api/agent-platform/workspaces/${workspaceIdSchema.parse(workspaceId)}/knowledge-bases`
const pathFor = (workspaceId: string, knowledgeId: string) =>
  `${base(workspaceId)}/${workspaceIdSchema.parse(knowledgeId)}`
export { pathFor as knowledgeBasePath }

function receipt<T>(
  response: Pick<AxiosResponse<unknown>, 'status' | 'headers' | 'data'>,
  schema: z.ZodType<T>,
  statuses = [200]
): T {
  const parsed = workspaceReadResponseSchema(schema).safeParse(response.data)
  if (
    !parsed.success ||
    !statuses.includes(response.status) ||
    !workspaceWriteReceiptHeadersMatch(response.headers, parsed.data.request_id)
  ) {
    throw makeError('INVALID_RESPONSE', response.status)
  }
  return parsed.data.data
}
async function read<T>(
  path: string,
  schema: z.ZodType<T>,
  signal?: AbortSignal
): Promise<T> {
  return receipt(
    await fetchWorkspaceRead(path, { ErrorType: KnowledgeReadError, signal }),
    schema
  )
}
export async function knowledgeWrite<T>(
  path: string,
  body: Record<string, unknown> | FormData,
  schema: z.ZodType<T>,
  session: WorkspaceWriteSession,
  signal?: AbortSignal,
  method: 'post' | 'patch' = 'post',
  key?: string
): Promise<T> {
  return receipt(
    await sendWorkspaceWrite({
      path,
      body,
      method,
      session,
      signal,
      makeError,
      ...(key ? { headers: { 'Idempotency-Key': key } } : {}),
    }),
    schema,
    [200, 201]
  )
}
export const listKnowledgeBases = (workspaceId: string, signal?: AbortSignal) =>
  read(
    base(workspaceId),
    z.object({ items: z.array(knowledgeBaseSchema) }),
    signal
  )
export const listKnowledgeDocuments = (
  workspaceId: string,
  knowledgeId: string,
  signal?: AbortSignal
) =>
  read(
    `${pathFor(workspaceId, knowledgeId)}/documents`,
    z.object({ items: z.array(knowledgeDocumentSchema) }),
    signal
  )
export const getKnowledgeDocument = (
  workspaceId: string,
  knowledgeId: string,
  documentId: string,
  signal?: AbortSignal
) =>
  read(
    `${pathFor(workspaceId, knowledgeId)}/documents/${workspaceIdSchema.parse(documentId)}`,
    documentDetailSchema,
    signal
  )
export const saveKnowledgeBase = (
  workspaceId: string,
  input: KnowledgeBaseInput,
  original: KnowledgeBase | undefined,
  key: string,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) =>
  knowledgeWrite(
    original ? pathFor(workspaceId, original.id) : base(workspaceId),
    {
      ...knowledgeBaseInputSchema.parse(input),
      ...(original ? { expected_revision: original.revision } : {}),
    },
    knowledgeBaseSchema,
    session,
    signal,
    original ? 'patch' : 'post',
    original ? undefined : key
  )
export async function deleteKnowledgeBase(
  workspaceId: string,
  knowledge: KnowledgeBase,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) {
  return receipt(
    await sendWorkspaceWrite({
      path: pathFor(workspaceId, knowledge.id),
      method: 'delete',
      body: { expected_revision: knowledge.revision },
      session,
      signal,
      makeError,
    }),
    z.object({ deleted: z.literal(true) })
  )
}
export async function deleteKnowledgeDocument(
  workspaceId: string,
  knowledgeId: string,
  documentId: string,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) {
  return receipt(
    await sendWorkspaceWrite({
      path: `${pathFor(workspaceId, knowledgeId)}/documents/${workspaceIdSchema.parse(documentId)}`,
      method: 'delete',
      session,
      signal,
      makeError,
    }),
    z.object({ deleted: z.literal(true) })
  )
}
export function documentUploadBody(
  file: File,
  options: SplitOptions
): FormData {
  const body = new FormData()
  body.set('file', file)
  for (const [key, value] of Object.entries(
    splitOptionsSchema.parse(options)
  )) {
    body.set(key, String(value))
  }
  return body
}
export const previewKnowledgeDocument = (
  workspaceId: string,
  knowledgeId: string,
  file: File,
  options: SplitOptions,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) =>
  knowledgeWrite(
    `${pathFor(workspaceId, knowledgeId)}/documents/preview`,
    documentUploadBody(file, options),
    knowledgePreviewSchema,
    session,
    signal
  )
export const uploadKnowledgeDocument = (
  workspaceId: string,
  knowledgeId: string,
  file: File,
  options: SplitOptions,
  key: string,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) =>
  knowledgeWrite(
    `${pathFor(workspaceId, knowledgeId)}/documents`,
    documentUploadBody(file, options),
    documentDetailSchema,
    session,
    signal,
    'post',
    key
  )
export const reprocessKnowledgeDocument = (
  workspaceId: string,
  knowledgeId: string,
  document: KnowledgeDocument,
  options: SplitOptions,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) =>
  knowledgeWrite(
    `${pathFor(workspaceId, knowledgeId)}/documents/${document.id}/reprocess`,
    {
      ...splitOptionsSchema.parse(options),
      expected_revision: document.revision,
    },
    documentDetailSchema,
    session,
    signal
  )
export const searchKnowledge = (
  workspaceId: string,
  knowledgeId: string,
  query: string,
  topK: number,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) =>
  knowledgeWrite(
    `${pathFor(workspaceId, knowledgeId)}/search`,
    { query: query.trim(), top_k: topK },
    knowledgeSearchSchema,
    session,
    signal
  )

export const previewAgentRetrieval = (
  workspaceId: string,
  knowledgeIds: string[],
  query: string,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) =>
  knowledgeWrite(
    `${base(workspaceId)}/preview-retrieval`,
    { knowledge_base_ids: knowledgeIds, query: query.trim() },
    knowledgeSearchSchema.refine(
      ({ hits }) =>
        hits.length <= 4 &&
        hits.every(
          (hit) =>
            knowledgeIds.includes(hit.knowledge_base_id) &&
            workspaceIdSchema.safeParse(hit.document_id).success
        )
    ),
    session,
    signal
  )
