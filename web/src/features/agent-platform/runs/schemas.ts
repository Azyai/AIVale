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
import { z } from 'zod'

import { isAgentText } from '../agents/schemas'

const utf8 = new TextEncoder()
// The end assertion also rejects a final newline (JavaScript's $ does not).
export const runIdSchema = z
  .string()
  .regex(/^[1-9][0-9]{0,18}(?![\s\S])/)
  .refine((value) => value.length < 19 || value <= '9223372036854775807')
const safeInteger = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
export const runStatusSchema = z.enum([
  'queued',
  'running',
  'waiting_approval',
  'cancelling',
  'succeeded',
  'failed',
  'cancelled',
  'timed_out',
])
export const runModeSchema = z.enum(['debug', 'production'])
export const runUsageStateSchema = z.enum([
  'pending',
  'partial',
  'final',
  'reconciliation_required',
])
export const runErrorCodeSchema = z.enum([
  'AG_INVALID_ARGUMENT',
  'AG_AUTH_REQUIRED',
  'AG_PERMISSION_DENIED',
  'AG_RESOURCE_NOT_FOUND',
  'AG_DRAFT_REVISION_CONFLICT',
  'AG_IDEMPOTENCY_CONFLICT',
  'AG_REQUEST_IN_PROGRESS',
  'AG_INVALID_STATE',
  'AG_RESOURCE_IN_USE',
  'AG_EVENT_CURSOR_EXPIRED',
  'AG_PAYLOAD_TOO_LARGE',
  'AG_DEPENDENCY_UNAVAILABLE',
  'AG_TOOL_SCHEMA_CHANGED',
  'AG_SKILL_REJECTED',
  'AG_CONCURRENCY_LIMIT',
  'AG_BUDGET_EXCEEDED',
  'AG_FUNDING_UNAVAILABLE',
  'AG_RUNTIME_UNAVAILABLE',
  'AG_TOOL_UPSTREAM_ERROR',
  'AG_STEP_TIMEOUT',
  'CALL_OUTCOME_UNKNOWN',
  'AG_RECONCILIATION_PENDING',
  'AG_INTERNAL_ERROR',
])
export const runQuotaSchema = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,9})(?![\s\S])/)
  .refine((value) => value.length < 10 || value <= '2147483647')
export const runLimitsSchema = z.strictObject({
  max_steps: z.number().int().min(1).max(64),
  max_model_calls: z.literal(1),
  max_tool_calls: z.literal(0),
  timeout_seconds: z.number().int().min(1).max(300),
  max_cost_quota: runQuotaSchema,
})
const runLimitReductionsSchema = runLimitsSchema
  .partial()
  .extend({
    max_cost_quota: runQuotaSchema.refine((value) => value !== '0').optional(),
  })
  .refine((value) => Object.keys(value).length > 0)

function boundedInput(value: Record<string, unknown>): boolean {
  const pending = [{ value: value as unknown, depth: 0 }]
  let nodes = 0
  while (pending.length) {
    const current = pending.pop()
    if (!current) return false
    if (++nodes > 4096 || current.depth > 16) return false
    if (current.value === null || typeof current.value === 'boolean') continue
    if (typeof current.value === 'number') {
      if (
        !Number.isFinite(current.value) ||
        (Number.isInteger(current.value) &&
          !Number.isSafeInteger(current.value))
      ) {
        return false
      }
      continue
    }
    if (typeof current.value === 'string') {
      if (!isAgentText(current.value, 32768)) return false
      continue
    }
    if (typeof current.value !== 'object') return false
    if (
      !Array.isArray(current.value) &&
      Object.getPrototypeOf(current.value) !== Object.prototype &&
      Object.getPrototypeOf(current.value) !== null
    ) {
      return false
    }
    for (const [key, item] of Object.entries(current.value)) {
      if (!isAgentText(key, 32768)) return false
      pending.push({ value: item, depth: current.depth + 1 })
    }
  }
  return utf8.encode(JSON.stringify(value)).length <= 32768
}

export const runInputSchema = z
  .record(z.string(), z.unknown())
  .refine(boundedInput)
const reservedMetadataNames = new Set([
  'authorization',
  'password',
  'secret',
  'token',
  'api_key',
  'key',
  'access_token',
  'caller_token_id',
  'funding_token_id',
  'team_id',
  'workspace_id',
  'user_id',
  'created_by',
  'subject_id',
  'subject_type',
  'permissions',
  'auth_snapshot',
  'auth_snapshot_json',
  'budget',
  'limits',
  'mode',
  'trigger_type',
  'priority',
  'admission',
  'version_id',
  'agent_version_id',
])
const metadataSchema = z
  .record(
    z.string(),
    z.union([z.string(), z.number().finite(), z.boolean(), z.null()])
  )
  .refine(
    (value) =>
      Object.keys(value).length <= 32 &&
      Object.keys(value).every(
        (key) =>
          key.length > 0 &&
          isAgentText(key, 128) &&
          !reservedMetadataNames.has(key.toLowerCase())
      ) &&
      utf8.encode(JSON.stringify(value)).length <= 4096
  )
const creationFields = {
  input: runInputSchema,
  funding_token_id: runIdSchema.optional(),
  limits: runLimitReductionsSchema.optional(),
  metadata: metadataSchema.optional(),
}
export const debugRunInputSchema = z.strictObject({
  ...creationFields,
  draft_revision: safeInteger.min(1),
})
export const publishedRunInputSchema = z.strictObject({
  ...creationFields,
  version_id: runIdSchema.optional(),
})
export type DebugRunInput = z.infer<typeof debugRunInputSchema>
export type PublishedRunInput = z.infer<typeof publishedRunInputSchema>

export const runSummarySchema = z.strictObject({
  id: runIdSchema,
  workspace_id: runIdSchema,
  agent_id: runIdSchema,
  agent_version_id: runIdSchema,
  created_by: runIdSchema,
  status: runStatusSchema,
  mode: runModeSchema,
  usage_state: runUsageStateSchema,
  created_at: safeInteger,
  started_at: safeInteger.nullable(),
  finished_at: safeInteger.nullable(),
  step_count: safeInteger,
  model_call_count: safeInteger,
  tool_call_count: safeInteger,
  error_code: runErrorCodeSchema.nullable(),
})
export const runDetailSchema = runSummarySchema
  .extend({
    caller_token_id: runIdSchema.nullable(),
    funding_token_id: runIdSchema.nullable(),
    limits: runLimitsSchema,
    quota_unit: z.literal('platform_quota'),
    consumed_quota: runQuotaSchema.nullable(),
    reserved_quota: runQuotaSchema.nullable(),
    result: z
      .strictObject({
        text: z.string().refine((value) => isAgentText(value, 32768)),
      })
      .nullable(),
    content_allowed: z.boolean(),
    usage_allowed: z.boolean(),
  })
  .refine(
    (value) =>
      (value.content_allowed || value.result === null) &&
      (value.usage_allowed ||
        (value.consumed_quota === null &&
          value.reserved_quota === null &&
          value.caller_token_id === null &&
          value.funding_token_id === null))
  )
export const runPageSchema = z.strictObject({
  items: z.array(runSummarySchema).max(100),
  total: safeInteger,
  page: safeInteger.min(1),
  page_size: z.number().int().min(1).max(100),
})
export const runListSearchSchema = z
  .strictObject({
    page: safeInteger.min(1),
    page_size: z.number().int().min(1).max(100),
    sort: z.enum([
      'created_at:desc,id:desc',
      'created_at:asc,id:asc',
      'id:asc',
      'id:desc',
    ]),
    agent_id: runIdSchema.optional(),
    user_id: runIdSchema.optional(),
    status: runStatusSchema.optional(),
    mode: runModeSchema.optional(),
    from: safeInteger.optional(),
    to: safeInteger.optional(),
  })
  .refine(
    (value) =>
      value.from === undefined ||
      value.to === undefined ||
      value.from <= value.to
  )

export const runReceiptSchema = z.strictObject({
  id: runIdSchema,
  agent_id: runIdSchema,
  agent_version_id: runIdSchema,
  status: z.literal('queued'),
  mode: runModeSchema,
  created_at: safeInteger,
  links: z.strictObject({
    run: z.string().max(256),
    events: z.string().max(256),
  }),
})
export const runCancelInputSchema = z.strictObject({
  reason: z
    .string()
    .refine((value) => isAgentText(value, 1024) && value.trim() !== ''),
})
export const runCancellationSchema = z
  .strictObject({
    id: runIdSchema,
    status: z.enum([
      'cancelling',
      'succeeded',
      'failed',
      'cancelled',
      'timed_out',
    ]),
    updated_at: safeInteger.min(1),
    cancel_requested_at: safeInteger.min(1).nullable(),
    links: z.strictObject({
      run: z.string().max(256),
      events: z.string().max(256),
    }),
  })
  .refine(
    (value) =>
      (value.status !== 'cancelling' || value.cancel_requested_at !== null) &&
      (value.cancel_requested_at === null ||
        value.cancel_requested_at <= value.updated_at)
  )
export type RunCancelInput = z.infer<typeof runCancelInputSchema>
export type RunCancellation = z.infer<typeof runCancellationSchema>
export const runEventSchema = z.strictObject({
  schema_version: z.literal(1),
  run_id: runIdSchema,
  seq: safeInteger.min(1),
  type: z.string().regex(/^[a-z][a-z0-9_.]{0,63}(?![\s\S])/),
  created_at: safeInteger,
  step_id: runIdSchema.optional(),
  payload: z.strictObject({
    status: runStatusSchema.optional(),
    step_status: z
      .enum([
        'pending',
        'running',
        'waiting_approval',
        'succeeded',
        'failed',
        'cancelled',
        'skipped',
        'outcome_unknown',
      ])
      .optional(),
    call_state: z
      .enum([
        'prepared',
        'dispatched',
        'responded',
        'settled',
        'outcome_unknown',
        'rejected',
      ])
      .optional(),
    reservation_state: z
      .enum(['reserved', 'settled', 'released', 'outcome_unknown'])
      .optional(),
    error_code: runErrorCodeSchema.optional(),
  }),
})
export type RunStatus = z.infer<typeof runStatusSchema>
export type RunMode = z.infer<typeof runModeSchema>
export type RunUsageState = z.infer<typeof runUsageStateSchema>
export type RunSummary = z.infer<typeof runSummarySchema>
export type RunDetail = z.infer<typeof runDetailSchema>
export type RunPage = z.infer<typeof runPageSchema>
export type RunListSearch = z.infer<typeof runListSearchSchema>
export type RunEvent = z.infer<typeof runEventSchema>
export type RunAdmissionReceipt = z.infer<typeof runReceiptSchema> & {
  idempotencyExpiresAt: number
}
