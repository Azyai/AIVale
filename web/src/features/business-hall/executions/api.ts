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
  workspaceIdSchema,
  workspaceReadResponseSchema,
  workspaceWriteReceiptHeadersMatch,
} from '@/features/agent-platform/business-hall'

export class BusinessWorkflowReadError extends AgentWorkspaceReadError {}

const workflowRunSummarySchema = z.strictObject({
  id: workspaceIdSchema,
  workspace_id: workspaceIdSchema,
  workflow_id: workspaceIdSchema,
  status: z.enum([
    'running',
    'cancelling',
    'succeeded',
    'failed',
    'cancelled',
    'timed_out',
  ]),
  created_at: z.number().int().positive().max(8640000000000000),
  deadline_at: z.number().int().nonnegative().max(8640000000000000),
  awaiting_review: z.boolean(),
})
const workflowRunPageSchema = z.strictObject({
  items: z.array(workflowRunSummarySchema).max(100),
  total: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  page: z.number().int().positive(),
  page_size: z.number().int().min(1).max(100),
})
export type WorkflowRunSummary = z.infer<typeof workflowRunSummarySchema>
export type WorkflowRunPage = z.infer<typeof workflowRunPageSchema>

export async function listBusinessWorkflowRuns(
  workspaceId: string,
  page: number,
  reviewPending: boolean,
  signal?: AbortSignal
): Promise<WorkflowRunPage> {
  const valid = workspaceIdSchema.safeParse(workspaceId)
  if (
    !valid.success ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 1000000
  ) {
    throw new BusinessWorkflowReadError('AG_INVALID_ARGUMENT', 400)
  }
  const query = new URLSearchParams({
    page: String(page),
    page_size: '20',
    review_pending: String(reviewPending),
  })
  const response = await fetchWorkspaceRead(
    `/api/agent-platform/workspaces/${workspaceId}/workflow-runs?${query}`,
    { signal, ErrorType: BusinessWorkflowReadError }
  )
  const parsed = workspaceReadResponseSchema(workflowRunPageSchema).safeParse(
    response.data
  )
  if (
    response.status !== 200 ||
    !parsed.success ||
    !workspaceWriteReceiptHeadersMatch(response.headers, parsed.data.request_id)
  ) {
    throw new BusinessWorkflowReadError('INVALID_RESPONSE', response.status)
  }
  const result = parsed.data.data
  if (
    result.page !== page ||
    result.page_size !== 20 ||
    result.total < result.items.length ||
    new Set(result.items.map((item) => item.id)).size !== result.items.length ||
    result.items.some(
      (item) =>
        item.workspace_id !== workspaceId ||
        (reviewPending && !item.awaiting_review)
    )
  ) {
    throw new BusinessWorkflowReadError('INVALID_RESPONSE', response.status)
  }
  return result
}
