import { z } from 'zod'

import { workspaceIdSchema as id } from '../lib/workspace-read-transport'

const integer = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const revision = integer.min(1)
const object = z.record(z.string(), z.unknown())
export const connectionSchema = z.strictObject({
  id,
  name: z.string(),
  endpoint_url: z.string(),
  transport: z.literal('http'),
  auth_mode: z.enum(['none', 'api_key', 'bearer']),
  credential_id: id.nullable(),
  status: z.enum(['active', 'disabled', 'error', 'archived']),
  revision,
  discovery_revision: integer,
  policy_epoch: revision,
  protocol_version: z.string().nullable(),
  last_checked_at: integer.nullable(),
  last_error_code: z.string().nullable(),
  created_at: integer,
  updated_at: integer,
})
export const toolSchema = z.strictObject({
  id,
  connection_id: id,
  name: z.string(),
  title: z.string().nullable(),
  description: z.string(),
  schema_hash: z.string().regex(/^[a-f0-9]{64}$/),
  risk_level: z.string(),
  approval_policy: z.string(),
  enabled: z.boolean(),
  present: z.boolean(),
  revision,
  discovery_revision: integer,
})
export const toolDetailSchema = toolSchema.extend({
  input_schema: object,
  output_schema: object.nullable(),
  annotations: object.nullable(),
})
export const callSchema = z
  .strictObject({
    id,
    connection_id: id,
    tool_id: id,
    tool_name: z.string(),
    schema_hash: z.string().regex(/^[a-f0-9]{64}$/),
    status: z.enum(['running', 'succeeded', 'failed', 'unknown']),
    error_code: z.string().nullable(),
    result: z
      .strictObject({ text: z.string(), structured_content: object.nullable() })
      .nullable(),
    created_at: integer,
    finished_at: integer.nullable(),
    duration_ms: integer.nullable(),
  })
  .refine((call) => {
    if (call.status === 'running') {
      return (
        call.result === null &&
        call.error_code === null &&
        call.finished_at === null &&
        call.duration_ms === null
      )
    }
    if (call.finished_at === null || call.duration_ms === null) return false
    if (call.status === 'succeeded') {
      return call.result !== null && call.error_code === null
    }
    return call.result === null && Boolean(call.error_code)
  }, 'Inconsistent MCP call receipt')
export const connectionInputSchema = z
  .object({
    name: z.string().trim().min(1).max(128),
    endpoint_url: z
      .string()
      .trim()
      .max(2048)
      .refine((value) => {
        try {
          const url = new URL(value)
          return (
            ['http:', 'https:'].includes(url.protocol) &&
            !url.username &&
            !url.password &&
            !url.search &&
            !url.hash
          )
        } catch {
          return false
        }
      }),
    transport: z.literal('http'),
    auth_mode: z.enum(['none', 'api_key', 'bearer']),
    credential_id: id.optional(),
  })
  .refine((input) =>
    input.auth_mode === 'none'
      ? input.credential_id === undefined
      : Boolean(input.credential_id)
  )
export const discoverySchema = z.strictObject({
  connection_id: id,
  revision,
  discovery_revision: integer,
  added: integer,
  changed: integer,
  removed: integer,
  unchanged: integer,
  requires_review: z.boolean(),
})
export const probeSchema = z.strictObject({
  connection: connectionSchema,
  protocol_version: z.string(),
  capabilities: object,
})
export function pageSchema<T extends z.ZodType>(schema: T) {
  return z.strictObject({
    items: z.array(schema).max(100),
    next_after_id: id.nullable(),
  })
}
export function parseArguments(text: string): Record<string, unknown> {
  const args = object.parse(JSON.parse(text))
  if (new TextEncoder().encode(JSON.stringify(args)).length > 16384) {
    throw new Error('arguments')
  }
  return args
}
export type Connection = z.infer<typeof connectionSchema>
export type ConnectionInput = z.infer<typeof connectionInputSchema>
export type Tool = z.infer<typeof toolSchema>
export type ToolDetail = z.infer<typeof toolDetailSchema>
export type MCPCall = z.infer<typeof callSchema>
export const statusLabels: Record<string, string> = {
  active: 'Active',
  disabled: 'Disabled',
  error: 'Connection error',
  archived: 'Archived',
  running: 'Running',
  succeeded: 'Succeeded',
  failed: 'Failed',
  unknown: 'Outcome unknown',
}
