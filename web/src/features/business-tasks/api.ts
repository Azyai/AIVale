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

import {
  AgentWorkspaceReadError,
  fetchWorkspaceRead,
  workspaceReadResponseSchema,
  AgentWorkspaceWriteError,
  sendWorkspaceWrite,
  workspaceWriteReceiptHeadersMatch,
  type WorkspaceWriteErrorFactory,
  type WorkspaceWriteSession,
} from '@/features/agent-platform/business-hall'

import {
  businessIdSchema,
  receiptSchema,
  taskDetailSchema,
  taskPageSchema,
  type TaskSearch,
  type TaskWrite,
} from './schemas'

export class BusinessTaskReadError extends AgentWorkspaceReadError {
  override name = 'BusinessTaskReadError'
}
export class BusinessTaskWriteError extends AgentWorkspaceWriteError<string> {
  override name = 'BusinessTaskWriteError'
}
const makeWriteError: WorkspaceWriteErrorFactory = (
  code,
  status,
  paths,
  retryable
) =>
  new BusinessTaskWriteError(
    code,
    status,
    paths?.filter((path): path is string => typeof path === 'string'),
    retryable
  )
const base = (workspaceId: string) =>
  `/api/business/workspaces/${workspaceId}/tasks`

export async function getBusinessCapabilities(signal?: AbortSignal) {
  const response = await fetchWorkspaceRead('/api/business/capabilities', {
    signal,
    ErrorType: BusinessTaskReadError,
  })
  const parsed = workspaceReadResponseSchema(
    z.object({ enabled: z.boolean() })
  ).safeParse(response.data)
  if (response.status !== 200 || !parsed.success) {
    throw new BusinessTaskReadError('INVALID_RESPONSE', response.status)
  }
  return parsed.data.data
}

export async function listBusinessTasks(
  workspaceId: string,
  search: TaskSearch,
  signal?: AbortSignal
) {
  businessIdSchema.parse(workspaceId)
  const response = await fetchWorkspaceRead(base(workspaceId), {
    signal,
    params: {
      page: search.page,
      page_size: search.page_size,
      q: search.q,
      status: search.status,
      mine: search.mine,
      ...(search.kind ? { kind: search.kind } : {}),
    },
    ErrorType: BusinessTaskReadError,
  })
  const parsed = workspaceReadResponseSchema(taskPageSchema).safeParse(
    response.data
  )
  if (
    response.status !== 200 ||
    !parsed.success ||
    parsed.data.data.page !== search.page ||
    parsed.data.data.page_size !== search.page_size ||
    parsed.data.data.items.some((task) => task.workspace_id !== workspaceId)
  ) {
    throw new BusinessTaskReadError('INVALID_RESPONSE', response.status)
  }
  return parsed.data.data
}

export async function getBusinessTask(
  workspaceId: string,
  taskId: string,
  signal?: AbortSignal
) {
  businessIdSchema.parse(workspaceId)
  businessIdSchema.parse(taskId)
  const response = await fetchWorkspaceRead(`${base(workspaceId)}/${taskId}`, {
    signal,
    ErrorType: BusinessTaskReadError,
  })
  const parsed = workspaceReadResponseSchema(taskDetailSchema).safeParse(
    response.data
  )
  if (
    response.status !== 200 ||
    !parsed.success ||
    parsed.data.data.task.id !== taskId ||
    parsed.data.data.task.workspace_id !== workspaceId ||
    [
      ...parsed.data.data.applications,
      ...parsed.data.data.deliveries,
      ...parsed.data.data.events,
    ].some((item) => item.task_id !== taskId)
  ) {
    throw new BusinessTaskReadError('INVALID_RESPONSE', response.status)
  }
  return parsed.data.data
}

/** Only an explicit user action dispatches a write; shared transport never replays it. */
export async function writeBusinessTask(
  workspaceId: string,
  session: WorkspaceWriteSession,
  request: TaskWrite
) {
  businessIdSchema.parse(workspaceId)
  if (request.operation !== 'create') businessIdSchema.parse(request.taskId)
  z.string().min(8).max(128).parse(request.key)
  let path = base(workspaceId)
  if (request.taskId) path += `/${request.taskId}`
  if (request.operation !== 'create' && request.operation !== 'edit') {
    path += `/${request.operation}`
  }
  const response = await sendWorkspaceWrite({
    path,
    method: request.operation === 'edit' ? 'patch' : 'post',
    body: request.body,
    session,
    makeError: makeWriteError,
    headers: { 'Idempotency-Key': request.key },
  })
  const parsed = workspaceReadResponseSchema(receiptSchema).safeParse(
    response.data
  )
  const status = request.operation === 'create' ? 201 : 200
  if (
    response.status !== status ||
    !parsed.success ||
    !workspaceWriteReceiptHeadersMatch(
      response.headers,
      parsed.data.request_id
    ) ||
    parsed.data.data.operation !== request.operation ||
    (request.taskId && parsed.data.data.task_id !== request.taskId) ||
    parsed.data.data.revision !==
      (request.operation === 'create'
        ? 1
        : Number(request.body.expected_revision) + 1) ||
    (['apply', 'withdraw', 'assign'].includes(request.operation) &&
      !parsed.data.data.application_id) ||
    (['deliver', 'reject', 'accept'].includes(request.operation) &&
      !parsed.data.data.delivery_id)
  ) {
    throw new BusinessTaskWriteError('INVALID_RESPONSE', response.status)
  }
  return parsed.data.data
}
