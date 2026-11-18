import { randomUUID } from '@/lib/random-id'
import type { AxiosResponse } from 'axios'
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
  workspaceWriteReceiptHeadersMatch,
  type WorkspaceWriteSession,
  type WorkspaceWriteErrorCode,
} from '../lib/workspace-write-transport'
import {
  callSchema,
  connectionInputSchema,
  connectionSchema,
  discoverySchema,
  pageSchema,
  probeSchema,
  toolDetailSchema,
  toolSchema,
  type Connection,
  type ConnectionInput,
  type ToolDetail,
} from './schemas'

export class MCPReadError extends AgentWorkspaceReadError {}
export class MCPWriteError extends AgentWorkspaceWriteError<string> {}
const makeError = (
  code: WorkspaceWriteErrorCode,
  status?: number,
  _fields?: readonly unknown[],
  retryable = false
) => new MCPWriteError(code, status, [], retryable)
const base = (workspaceId: string) =>
  `/api/agent-platform/workspaces/${workspaceIdSchema.parse(workspaceId)}/mcp-connections`
const pathFor = (workspaceId: string, connectionId: string) =>
  `${base(workspaceId)}/${workspaceIdSchema.parse(connectionId)}`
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
  signal?: AbortSignal,
  after?: string
) {
  const response = await fetchWorkspaceRead(path, {
    ErrorType: MCPReadError,
    signal,
    ...(after !== undefined
      ? {
          params: {
            limit: 20,
            ...(after ? { after_id: workspaceIdSchema.parse(after) } : {}),
          },
        }
      : {}),
  })
  return receipt(response, schema)
}
async function write<T>(
  path: string,
  body: Record<string, unknown>,
  schema: z.ZodType<T>,
  session: WorkspaceWriteSession,
  signal?: AbortSignal,
  method: 'post' | 'patch' = 'post',
  key?: string,
  statuses = [200, 201]
) {
  const response = await sendWorkspaceWrite({
    path,
    body,
    method,
    session,
    signal,
    makeError,
    ...(key ? { headers: { 'Idempotency-Key': key } } : {}),
  })
  return receipt(response, schema, statuses)
}
export const listConnections = (
  workspace: string,
  after: string,
  signal?: AbortSignal
) => read(base(workspace), pageSchema(connectionSchema), signal, after)
export async function getConnection(
  workspace: string,
  connection: string,
  signal?: AbortSignal
) {
  const result = await read(
    pathFor(workspace, connection),
    connectionSchema,
    signal
  )
  if (result.id !== connection) throw makeError('INVALID_RESPONSE', 200)
  return result
}
export async function listTools(
  workspace: string,
  connection: string,
  after: string,
  signal?: AbortSignal
) {
  const page = await read(
    `${pathFor(workspace, connection)}/tools`,
    pageSchema(toolSchema),
    signal,
    after
  )
  if (page.items.some((tool) => tool.connection_id !== connection)) {
    throw makeError('INVALID_RESPONSE', 200)
  }
  return page
}
export async function getTool(
  workspace: string,
  connection: string,
  tool: string,
  signal?: AbortSignal
) {
  const result = await read(
    `${pathFor(workspace, connection)}/tools/${workspaceIdSchema.parse(tool)}`,
    toolDetailSchema,
    signal
  )
  if (result.id !== tool || result.connection_id !== connection) {
    throw makeError('INVALID_RESPONSE', 200)
  }
  return result
}
export function saveConnection(
  workspace: string,
  input: ConnectionInput,
  original: Connection | undefined,
  key: string,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) {
  const config = connectionInputSchema.parse(input)
  return write(
    original ? pathFor(workspace, original.id) : base(workspace),
    {
      ...config,
      ...(original ? { expected_revision: original.revision } : {}),
    },
    connectionSchema,
    session,
    signal,
    original ? 'patch' : 'post',
    original ? undefined : key
  )
}
export async function connectionAction(
  workspace: string,
  connection: Connection,
  action: 'enable' | 'disable' | 'test' | 'discover',
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) {
  const path = `${pathFor(workspace, connection.id)}/${action}`
  const body = { expected_revision: connection.revision }
  if (action === 'test') return write(path, body, probeSchema, session, signal)
  if (action === 'discover') {
    return write(
      path,
      body,
      discoverySchema,
      session,
      signal,
      'post',
      randomUUID()
    )
  }
  return write(path, body, connectionSchema, session, signal)
}
export function setToolPolicy(
  workspace: string,
  connection: string,
  tool: ToolDetail,
  enabled: boolean,
  risk: 'read_only' | 'unknown',
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) {
  return write(
    `${pathFor(workspace, connection)}/tools/${tool.id}/policy`,
    { expected_revision: tool.revision, enabled, risk_level: risk },
    toolDetailSchema,
    session,
    signal,
    'patch'
  )
}
export async function callTool(
  workspace: string,
  connection: Connection,
  tool: ToolDetail,
  args: Record<string, unknown>,
  key: string,
  session: WorkspaceWriteSession,
  signal?: AbortSignal
) {
  const call = await write(
    `${pathFor(workspace, connection.id)}/tools/${tool.id}/calls`,
    {
      expected_revision: tool.revision,
      connection_revision: connection.revision,
      schema_hash: tool.schema_hash,
      arguments: args,
      confirmed: true,
    },
    callSchema,
    session,
    signal,
    'post',
    key,
    [200]
  )
  if (
    call.connection_id !== connection.id ||
    call.tool_id !== tool.id ||
    call.schema_hash !== tool.schema_hash ||
    call.tool_name !== tool.name
  ) {
    throw makeError('INVALID_RESPONSE', 200)
  }
  return call
}
export async function listCalls(
  workspace: string,
  connection: string,
  after: string,
  signal?: AbortSignal
) {
  const page = await read(
    `${pathFor(workspace, connection)}/calls`,
    pageSchema(callSchema),
    signal,
    after
  )
  if (page.items.some((call) => call.connection_id !== connection)) {
    throw makeError('INVALID_RESPONSE', 200)
  }
  return page
}
export async function getCall(
  workspace: string,
  connection: string,
  call: string,
  signal?: AbortSignal
) {
  const result = await read(
    `${pathFor(workspace, connection)}/calls/${workspaceIdSchema.parse(call)}`,
    callSchema,
    signal
  )
  if (result.connection_id !== connection || result.id !== call) {
    throw makeError('INVALID_RESPONSE', 200)
  }
  return result
}
