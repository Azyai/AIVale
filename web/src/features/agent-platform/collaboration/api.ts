import { z } from 'zod'

import {
  AgentWorkspaceReadError,
  fetchWorkspaceRead,
  workspaceIdSchema,
  workspaceReadResponseSchema,
} from '../lib/workspace-read-transport'
import {
  AgentWorkspaceWriteError,
  sendWorkspaceWrite,
  workspaceWriteReceiptHeadersMatch,
  type WorkspaceWriteSession,
} from '../lib/workspace-write-transport'

const graphID = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/)
export const workflowNodeSchema = z.strictObject({
  id: graphID,
  kind: z.enum([
    'start',
    'agent',
    'router',
    'join',
    'output',
    'tool',
    'review',
    'knowledge',
  ]),
  name: z.string().min(1).max(256),
  tool_id: z.string().max(64).optional(),
  knowledge_base_id: workspaceIdSchema.optional(),
  knowledge_top_k: z.number().int().min(1).max(8).optional(),
  tool_input: z.string().max(32768).optional(),
  input_template: z.string().max(32768).optional(),
  skills: z.array(z.string().max(64)).max(4).optional(),
  agent_id: workspaceIdSchema.optional(),
  version_id: workspaceIdSchema.optional(),
  model: z.string().min(1).max(256).optional(),
  task: z.string().max(2048).optional(),
  budget_quota: z
    .string()
    .regex(/^[1-9][0-9]{0,9}$/)
    .optional(),
  x: z.number().finite().min(-100000).max(100000),
  y: z.number().finite().min(-100000).max(100000),
})
export const workflowGraphSchema = z.strictObject({
  schema_version: z.literal(1),
  nodes: z.array(workflowNodeSchema).max(12),
  edges: z
    .array(
      z.strictObject({
        id: graphID,
        source: graphID,
        target: graphID,
        route: graphID.optional(),
      })
    )
    .max(32),
})
export type WorkflowGraph = z.infer<typeof workflowGraphSchema>
export type WorkflowNode = z.infer<typeof workflowNodeSchema>
export const workflowSchema = z.strictObject({
  id: workspaceIdSchema,
  name: z.string(),
  description: z.string(),
  revision: z.number().int().positive(),
  published_version_id: workspaceIdSchema.nullable(),
  graph: workflowGraphSchema.optional(),
})
export type Workflow = z.infer<typeof workflowSchema>
const statusSchema = z.enum([
  'waiting_review',
  'rejected',
  'pending',
  'ready',
  'queued',
  'running',
  'succeeded',
  'failed',
  'skipped',
  'cancelling',
  'cancelled',
  'timed_out',
])
export const workflowRunSchema = z.strictObject({
  deadline_at: z.number().int().positive().optional(),
  id: workspaceIdSchema,
  workflow_id: workspaceIdSchema,
  version_id: workspaceIdSchema,
  status: statusSchema,
  input: z.string(),
  error_code: z.string(),
  created_at: z.number().int().positive(),
  graph: workflowGraphSchema,
  nodes: z.record(
    graphID,
    z.strictObject({
      review: z
        .strictObject({
          content: z.string(),
          content_hash: z.string().regex(/^[a-f0-9]{64}$/),
          decision: z.enum(['', 'approve', 'reject']),
          reviewed_at: z.number().int().nonnegative(),
        })
        .optional(),
      status: statusSchema,
      run_id: workspaceIdSchema.nullable(),
      output: z.string(),
      error_code: z.string().nullable(),
      consumed_quota: z.string(),
      usage_state: z.string(),
      started_at: z.number().nullable(),
      finished_at: z.number().nullable(),
    })
  ),
  output: z.string(),
})
export type WorkflowRun = z.infer<typeof workflowRunSchema>
export type ReviewDecision = 'approve' | 'reject'
export const reviewWorkflow = (
  workspaceId: string,
  id: string,
  nodeId: string,
  contentHash: string,
  decision: ReviewDecision,
  session: WorkspaceWriteSession,
  signal: AbortSignal
) =>
  write(
    `${base(workspaceId)}/workflow-runs/${workspaceIdSchema.parse(id)}/review`,
    {
      node_id: graphID.parse(nodeId),
      content_hash: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .parse(contentHash),
      decision: z.enum(['approve', 'reject']).parse(decision),
    },
    z.strictObject({
      node_id: z.literal(nodeId),
      content_hash: z.literal(contentHash),
      decision: z.literal(decision),
      reviewed_at: z.number().int().positive(),
    }),
    session,
    signal
  )
const runsSchema = z
  .array(
    z.strictObject({
      id: workspaceIdSchema,
      workflow_id: workspaceIdSchema,
      status: statusSchema,
      created_at: z.number().int().positive(),
    })
  )
  .max(50)
class WorkflowReadError extends AgentWorkspaceReadError {}
export class WorkflowWriteError extends AgentWorkspaceWriteError<string> {}
const makeError = (
  code: ConstructorParameters<typeof WorkflowWriteError>[0],
  status?: number,
  fields: readonly unknown[] = [],
  retryable?: boolean
) =>
  new WorkflowWriteError(
    code,
    status,
    fields.filter((field): field is string => typeof field === 'string'),
    retryable
  )
const base = (workspaceId: string) =>
  `/api/agent-platform/workspaces/${workspaceIdSchema.parse(workspaceId)}`
async function read<T>(
  path: string,
  schema: z.ZodType<T>,
  signal?: AbortSignal
): Promise<T> {
  const response = await fetchWorkspaceRead(path, {
    signal,
    ErrorType: WorkflowReadError,
  })
  const parsed = workspaceReadResponseSchema(schema).safeParse(response.data)
  if (
    response.status !== 200 ||
    !parsed.success ||
    !workspaceWriteReceiptHeadersMatch(response.headers, parsed.data.request_id)
  ) {
    throw new WorkflowReadError('INVALID_RESPONSE', response.status)
  }
  return parsed.data.data
}
async function write<T>(
  path: string,
  body: Record<string, unknown>,
  schema: z.ZodType<T>,
  session: WorkspaceWriteSession,
  signal: AbortSignal,
  method: 'post' | 'put' = 'post',
  key?: string
): Promise<T> {
  const response = await sendWorkspaceWrite({
    method,
    path,
    body: structuredClone(body),
    session,
    signal,
    makeError,
    headers: key ? { 'Idempotency-Key': key } : undefined,
  })
  const parsed = workspaceReadResponseSchema(schema).safeParse(response.data)
  if (
    response.status !== 200 ||
    !parsed.success ||
    !workspaceWriteReceiptHeadersMatch(response.headers, parsed.data.request_id)
  ) {
    throw makeError('INVALID_RESPONSE', response.status, [], true)
  }
  return parsed.data.data
}
export const listWorkflows = (workspaceId: string, signal?: AbortSignal) =>
  read(
    `${base(workspaceId)}/workflows`,
    z.array(workflowSchema).max(100),
    signal
  )
export const getWorkflow = (
  workspaceId: string,
  id: string,
  signal?: AbortSignal
) =>
  read(
    `${base(workspaceId)}/workflows/${workspaceIdSchema.parse(id)}`,
    workflowSchema.required({ graph: true }).refine((value) => value.id === id),
    signal
  )
export const listWorkflowRuns = (workspaceId: string, signal?: AbortSignal) =>
  read(`${base(workspaceId)}/workflow-runs`, runsSchema, signal)
export const getWorkflowRun = (
  workspaceId: string,
  id: string,
  signal?: AbortSignal
) =>
  read(
    `${base(workspaceId)}/workflow-runs/${workspaceIdSchema.parse(id)}`,
    workflowRunSchema.refine((value) => value.id === id),
    signal
  )
export const saveWorkflow = (
  workspaceId: string,
  id: string | undefined,
  input: {
    name: string
    description: string
    expected_revision: number
    graph: WorkflowGraph
  },
  key: string,
  session: WorkspaceWriteSession,
  signal: AbortSignal
) =>
  write(
    `${base(workspaceId)}/workflows${id ? `/${workspaceIdSchema.parse(id)}` : ''}`,
    input,
    workflowSchema.required({ graph: true }),
    session,
    signal,
    id ? 'put' : 'post',
    id ? undefined : key
  )
export const publishWorkflow = (
  workspaceId: string,
  id: string,
  revision: number,
  session: WorkspaceWriteSession,
  signal: AbortSignal
) =>
  write(
    `${base(workspaceId)}/workflows/${workspaceIdSchema.parse(id)}/publish`,
    { expected_revision: revision },
    workflowSchema.required({ graph: true }),
    session,
    signal
  )
export const startWorkflow = (
  workspaceId: string,
  id: string,
  input: { version_id: string; funding_token_id?: string; input: string },
  key: string,
  session: WorkspaceWriteSession,
  signal: AbortSignal
) =>
  write(
    `${base(workspaceId)}/workflows/${workspaceIdSchema.parse(id)}/run`,
    input,
    z.strictObject({ id: workspaceIdSchema }),
    session,
    signal,
    'post',
    key
  )
export const cancelWorkflow = (
  workspaceId: string,
  id: string,
  session: WorkspaceWriteSession,
  signal: AbortSignal
) =>
  write(
    `${base(workspaceId)}/workflow-runs/${workspaceIdSchema.parse(id)}/cancel`,
    {},
    z.strictObject({ status: z.literal('accepted') }),
    session,
    signal
  )
