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
  type AxiosResponse,
} from 'axios'
import { z } from 'zod'

import { api, getFreshAuthHeaders } from '@/lib/api'
import { safeServerErrorMessage } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import {
  isCurrentWorkspaceWriteSession,
  workspaceWriteReceiptExpiry,
  workspaceWriteReceiptHeadersMatch,
  type WorkspaceWriteSession,
} from '../lib/workspace-write-transport'
import {
  debugRunInputSchema,
  publishedRunInputSchema,
  runCancelInputSchema,
  runCancellationSchema,
  runDetailSchema,
  runErrorCodeSchema,
  runIdSchema,
  runListSearchSchema,
  runPageSchema,
  runReceiptSchema,
  type DebugRunInput,
  type PublishedRunInput,
  type RunAdmissionReceipt,
  type RunCancelInput,
  type RunCancellation,
  type RunDetail,
  type RunListSearch,
  type RunPage,
} from './schemas'

const errorStatuses = {
  AG_INVALID_ARGUMENT: 400,
  AG_AUTH_REQUIRED: 401,
  AG_PERMISSION_DENIED: 403,
  AG_RESOURCE_NOT_FOUND: 404,
  AG_DRAFT_REVISION_CONFLICT: 409,
  AG_IDEMPOTENCY_CONFLICT: 409,
  AG_REQUEST_IN_PROGRESS: 409,
  AG_INVALID_STATE: 409,
  AG_RESOURCE_IN_USE: 409,
  AG_EVENT_CURSOR_EXPIRED: 410,
  AG_PAYLOAD_TOO_LARGE: 413,
  AG_DEPENDENCY_UNAVAILABLE: 422,
  AG_TOOL_SCHEMA_CHANGED: 422,
  AG_SKILL_REJECTED: 422,
  AG_CONCURRENCY_LIMIT: 429,
  AG_BUDGET_EXCEEDED: 429,
  AG_FUNDING_UNAVAILABLE: 409,
  AG_RUNTIME_UNAVAILABLE: 503,
  AG_TOOL_UPSTREAM_ERROR: 502,
  AG_STEP_TIMEOUT: 504,
  CALL_OUTCOME_UNKNOWN: 409,
  AG_RECONCILIATION_PENDING: 503,
  AG_INTERNAL_ERROR: 500,
} as const
export type AgentRunErrorCode =
  | keyof typeof errorStatuses
  | 'INVALID_RESPONSE'
  | 'REQUEST_FAILED'
export class AgentRunApiError extends Error {
  readonly name = 'AgentRunApiError'
  readonly [safeServerErrorMessage] = true
  constructor(
    readonly code: AgentRunErrorCode,
    readonly status?: number,
    readonly fields: readonly string[] = [],
    readonly retryable = false
  ) {
    super('Request failed')
  }
}
const requestIdSchema = z.string().regex(/^[a-zA-Z0-9_.:-]{1,64}(?![\s\S])/)
const problemSchema = z.strictObject({
  success: z.literal(false),
  code: runErrorCodeSchema,
  message: z.string().max(512),
  request_id: requestIdSchema,
  data: z.strictObject({
    field_errors: z
      .array(
        z.strictObject({
          path: z.string().max(256),
          message: z.string().max(256),
        })
      )
      .max(100),
    retryable: z.boolean(),
  }),
})
const publicFields = new Set([
  'request',
  'input',
  'draft_revision',
  'version_id',
  'funding_token_id',
  'metadata',
  'limits',
  'limits.max_steps',
  'limits.max_model_calls',
  'limits.max_tool_calls',
  'limits.timeout_seconds',
  'limits.max_cost_quota',
  'idempotency_key',
  'cursor',
  'query',
  'reason',
])
export function decodeRunProblem(
  data: unknown,
  status: number
): AgentRunApiError {
  const parsed = problemSchema.safeParse(data)
  if (!parsed.success || errorStatuses[parsed.data.code] !== status) {
    return new AgentRunApiError('REQUEST_FAILED', status, [], status >= 500)
  }
  return new AgentRunApiError(
    parsed.data.code,
    status,
    parsed.data.data.field_errors
      .map((item) => item.path)
      .filter((path) => publicFields.has(path)),
    parsed.data.data.retryable
  )
}

export function runCollectionPath(workspaceId: string): string {
  if (!runIdSchema.safeParse(workspaceId).success) {
    throw new AgentRunApiError('AG_INVALID_ARGUMENT', 400)
  }
  return `/api/agent-platform/workspaces/${workspaceId}/runs`
}
export function runDetailPath(workspaceId: string, runId: string): string {
  if (!runIdSchema.safeParse(runId).success) {
    throw new AgentRunApiError('AG_INVALID_ARGUMENT', 400)
  }
  return `${runCollectionPath(workspaceId)}/${runId}`
}
export function requireRunSession(
  session: WorkspaceWriteSession,
  signal?: AbortSignal
): string {
  if (signal?.aborted) throw new CanceledError()
  if (!isCurrentWorkspaceWriteSession(session)) {
    throw new AgentRunApiError('AG_AUTH_REQUIRED', 401)
  }
  const bearer = useAuthStore.getState().auth.accessToken
  if (!bearer) throw new AgentRunApiError('AG_AUTH_REQUIRED', 401)
  return bearer
}
function currentSession(): WorkspaceWriteSession {
  const { auth } = useAuthStore.getState()
  if (!auth.user || !auth.session) {
    throw new AgentRunApiError('AG_AUTH_REQUIRED', 401)
  }
  const session = { userId: auth.user.id, sessionId: auth.session.sid }
  requireRunSession(session)
  return session
}
export async function freshRunHeaders(
  session: WorkspaceWriteSession,
  signal?: AbortSignal
): Promise<Record<string, string>> {
  requireRunSession(session, signal)
  try {
    await getFreshAuthHeaders()
  } catch {
    requireRunSession(session, signal)
    throw new AgentRunApiError('REQUEST_FAILED', undefined, [], true)
  }
  return { Authorization: `Bearer ${requireRunSession(session, signal)}` }
}

async function requestRun(
  path: string,
  session: WorkspaceWriteSession,
  signal?: AbortSignal,
  body?: Record<string, unknown>,
  key?: string
): Promise<AxiosResponse<unknown>> {
  // Freeze the submitted intent before refreshing; callers may keep editing.
  const encodedBody = body ? JSON.stringify(body) : undefined
  await freshRunHeaders(session, signal)
  try {
    const response = await api.request<unknown>({
      method: body ? 'post' : 'get',
      url: path,
      data: body,
      signal,
      skipAuthRefresh: true,
      skipErrorHandler: true,
      disableDuplicate: true,
      headers: key ? { 'Idempotency-Key': key } : undefined,
      transformRequest: [
        (_data, headers) => {
          headers.set(
            'Authorization',
            `Bearer ${requireRunSession(session, signal)}`
          )
          if (!body) return undefined
          headers.set('Content-Type', 'application/json')
          return encodedBody
        },
      ],
    })
    requireRunSession(session, signal)
    return response
  } catch (error) {
    requireRunSession(session, signal)
    if (isCancel(error)) throw new CanceledError()
    if (error instanceof AgentRunApiError) throw error
    const reply = isAxiosError<unknown>(error) ? error.response : undefined
    if (reply) throw decodeRunProblem(reply.data, reply.status)
    throw new AgentRunApiError('REQUEST_FAILED', undefined, [], true)
  }
}
function readResponse<T>(
  response: AxiosResponse<unknown>,
  schema: z.ZodType<T>,
  accepted = false
): T {
  const parsed = z
    .strictObject({
      success: z.literal(true),
      code: z.literal(accepted ? 'ACCEPTED' : 'OK'),
      message: z.literal(''),
      request_id: requestIdSchema,
      data: schema,
    })
    .safeParse(response.data)
  if (
    !parsed.success ||
    response.status !== (accepted ? 202 : 200) ||
    !workspaceWriteReceiptHeadersMatch(response.headers, parsed.data.request_id)
  ) {
    throw new AgentRunApiError(
      'INVALID_RESPONSE',
      response.status,
      [],
      accepted
    )
  }
  return parsed.data.data
}
export async function getRun(
  workspaceId: string,
  runId: string,
  signal?: AbortSignal
): Promise<RunDetail> {
  const run = readResponse(
    await requestRun(
      runDetailPath(workspaceId, runId),
      currentSession(),
      signal
    ),
    runDetailSchema
  )
  if (run.id !== runId || run.workspace_id !== workspaceId) {
    throw new AgentRunApiError('INVALID_RESPONSE')
  }
  return run
}
export async function cancelRun(
  workspaceId: string,
  runId: string,
  input: RunCancelInput,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
): Promise<RunCancellation> {
  const path = runDetailPath(workspaceId, runId)
  const parsed = runCancelInputSchema.safeParse(input)
  if (!parsed.success) {
    throw new AgentRunApiError('AG_INVALID_ARGUMENT', 400, ['reason'])
  }
  const receipt = readResponse(
    await requestRun(`${path}/cancel`, session, signal, parsed.data),
    runCancellationSchema,
    true
  )
  if (
    receipt.id !== runId ||
    receipt.links.run !== path ||
    receipt.links.events !== `${path}/events`
  ) {
    throw new AgentRunApiError('INVALID_RESPONSE', 202, [], true)
  }
  return receipt
}
export async function listRuns(
  workspaceId: string,
  search: RunListSearch,
  signal?: AbortSignal
): Promise<RunPage> {
  const parsed = runListSearchSchema.safeParse(search)
  if (!parsed.success) throw new AgentRunApiError('AG_INVALID_ARGUMENT', 400)
  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(parsed.data)) {
    if (value !== undefined) params.set(name, String(value))
  }
  const page = readResponse(
    await requestRun(
      `${runCollectionPath(workspaceId)}?${params}`,
      currentSession(),
      signal
    ),
    runPageSchema
  )
  if (
    page.page !== search.page ||
    page.page_size !== search.page_size ||
    page.total < page.items.length ||
    page.items.some(
      (run) =>
        run.workspace_id !== workspaceId ||
        (search.agent_id !== undefined && run.agent_id !== search.agent_id)
    )
  ) {
    throw new AgentRunApiError('INVALID_RESPONSE')
  }
  return page
}
async function createRun(
  workspaceId: string,
  agentId: string,
  input: DebugRunInput | PublishedRunInput,
  key: string,
  session: WorkspaceWriteSession,
  debug: boolean,
  signal?: AbortSignal,
  instructions = false
): Promise<RunAdmissionReceipt> {
  const collection = runCollectionPath(workspaceId).replace(
    /\/runs$/,
    '/agents'
  )
  const parsed = (
    debug ? debugRunInputSchema : publishedRunInputSchema
  ).safeParse(input)
  if (
    !runIdSchema.safeParse(agentId).success ||
    !parsed.success ||
    !/^[\x21-\x7e]{16,128}(?![\s\S])/.test(key)
  ) {
    throw new AgentRunApiError('AG_INVALID_ARGUMENT', 400)
  }
  if (new TextEncoder().encode(JSON.stringify(parsed.data)).length > 61440) {
    throw new AgentRunApiError('AG_PAYLOAD_TOO_LARGE', 413)
  }
  let endpoint = debug ? 'debug-runs' : 'runs'
  if (instructions) endpoint = 'instruction-runs'
  const response = await requestRun(
    `${collection}/${agentId}/${endpoint}`,
    session,
    signal,
    parsed.data,
    key
  )
  const receipt = readResponse(response, runReceiptSchema, true)
  const idempotencyExpiresAt = workspaceWriteReceiptExpiry(response.headers)
  const path = runDetailPath(workspaceId, receipt.id)
  if (
    !idempotencyExpiresAt ||
    !Number.isSafeInteger(idempotencyExpiresAt) ||
    receipt.agent_id !== agentId ||
    receipt.mode !== (debug ? 'debug' : 'production') ||
    receipt.links.run !== path ||
    receipt.links.events !== `${path}/events` ||
    response.headers.location !== path ||
    (!debug &&
      'version_id' in parsed.data &&
      parsed.data.version_id !== undefined &&
      receipt.agent_version_id !== parsed.data.version_id)
  ) {
    throw new AgentRunApiError('INVALID_RESPONSE', response.status, [], true)
  }
  return { ...receipt, idempotencyExpiresAt }
}
export function createDebugRun(
  workspaceId: string,
  agentId: string,
  input: DebugRunInput,
  key: string,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
): Promise<RunAdmissionReceipt> {
  return createRun(workspaceId, agentId, input, key, session, true, signal)
}
export function createInstructionRun(
  workspaceId: string,
  agentId: string,
  input: DebugRunInput,
  key: string,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) {
  return createRun(
    workspaceId,
    agentId,
    input,
    key,
    session,
    true,
    signal,
    true
  )
}
export function createPublishedRun(
  workspaceId: string,
  agentId: string,
  input: PublishedRunInput,
  key: string,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
): Promise<RunAdmissionReceipt> {
  return createRun(workspaceId, agentId, input, key, session, false, signal)
}

const fundingKeySchema = z
  .strictObject({
    id: runIdSchema,
    name: z.string().max(1024),
    available: z.boolean(),
    reason: z.enum([
      '',
      'disabled',
      'expired',
      'exhausted',
      'unsupported_policy',
      'subscription',
      'wallet_empty',
    ]),
  })
  .refine((key) => key.available === (key.reason === ''))
export type RunFundingTokenOption = z.infer<typeof fundingKeySchema>
export type RunFundingTokenPage = {
  items: RunFundingTokenOption[]
  total: number
  hasMore: boolean
  personal: boolean
}
export async function listRunFundingTokens(
  workspaceId: string,
  page = 1,
  query = '',
  signal?: AbortSignal,
  purpose: 'agent' | 'relay' = 'agent'
): Promise<RunFundingTokenPage> {
  const params = new URLSearchParams({
    page: String(page),
    page_size: '25',
    q: query,
  })
  if (purpose === 'relay') params.set('purpose', purpose)
  const response = await requestRun(
    `/api/agent-platform/workspaces/${runIdSchema.parse(workspaceId)}/funding-keys?${params}`,
    currentSession(),
    signal
  )
  const parsed = z
    .strictObject({
      success: z.literal(true),
      code: z.literal('OK'),
      message: z.literal(''),
      request_id: z.string(),
      data: z.strictObject({
        items: z.array(fundingKeySchema).max(25),
        total: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
        page: z.literal(page),
        page_size: z.literal(25),
        personal: z.boolean(),
      }),
    })
    .safeParse(response.data)
  if (
    response.status !== 200 ||
    !parsed.success ||
    !workspaceWriteReceiptHeadersMatch(
      response.headers,
      parsed.data.request_id
    ) ||
    parsed.data.data.total < parsed.data.data.items.length
  ) {
    throw new AgentRunApiError('INVALID_RESPONSE', response.status)
  }
  return { ...parsed.data.data, hasMore: page * 25 < parsed.data.data.total }
}
