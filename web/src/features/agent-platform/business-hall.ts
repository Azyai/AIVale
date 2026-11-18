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
// Public composition boundary for the business hall. Execution commands retain
// their existing domain authorization, receipts and accounting behavior.
import './collaboration/workflow.css'

export {
  useAgentWorkspace,
  useAgentWorkspaces,
  usePersonalWorkspace,
  useAgentPlatformCapabilities,
  isAgentPlatformAvailable,
} from './queries'
export { defaultWorkspaceListSearch } from './lib/workspace-list-search'
export type { WorkspaceListSearch } from './lib/workspace-list-search'
export type { AgentWorkspaceSummary } from './workspace-list-api'
export type { AgentWorkspaceDetail } from './workspace-detail-api'
export { isAgentWorkspaceId } from './workspace-detail-api'
export {
  workspaceIdSchema,
  AgentWorkspaceReadError,
  fetchWorkspaceRead,
  workspaceReadResponseSchema,
} from './lib/workspace-read-transport'
export {
  isCurrentWorkspaceWriteSession,
  workspaceWriteReceiptHeadersMatch,
  AgentWorkspaceWriteError,
  sendWorkspaceWrite,
} from './lib/workspace-write-transport'
export type {
  WorkspaceWriteSession,
  WorkspaceWriteErrorFactory,
} from './lib/workspace-write-transport'
export { useWorkspaceDateFormat } from './hooks/use-workspace-date-format'
export { useRunSession } from './runs/hooks/use-run-observation'
export { listRuns, AgentRunApiError } from './runs/api'
export { RunTable } from './runs/components/run-table'
export { DEFAULT_RUN_SEARCH } from './runs/search'
export { runStatusSchema } from './runs/schemas'
export type { RunListSearch } from './runs/schemas'
export {
  cancelWorkflow,
  getWorkflowRun,
  reviewWorkflow,
} from './collaboration/api'
export type { WorkflowRun, ReviewDecision } from './collaboration/api'
export { WorkflowRunView } from './collaboration/run-view'
export { statusKeys as workflowStatusKeys } from './collaboration/constants'
