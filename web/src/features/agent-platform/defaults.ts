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
import { getFixedT } from 'i18next'

import { listKnowledgeBases } from '@/features/knowledge/api'

import {
  AgentApiError,
  createAgent,
  listAllAgentModelOptions,
  getAgent,
  getAgentDraft,
  listAgentModelOptions,
  listAgents,
  saveAgentDraft,
} from './agents/api'
import { getAgentVersion, publishAgentVersion } from './agents/release-api'
import { agentRolePresets } from './agents/role-presets'
import type { AgentConfigInput } from './agents/schemas'
import {
  getWorkflow,
  listWorkflows,
  publishWorkflow,
  saveWorkflow,
  WorkflowWriteError,
  type WorkflowGraph,
} from './collaboration/api'
import type { WorkspaceWriteSession } from './lib/workspace-write-transport'
import {
  buildScenarioGraph,
  isSearchableScenarioBase,
  scenarioRoleName,
  workflowScenarios,
  type WorkflowScenarioKey,
} from './scenario-catalog'
import { listWorkflowCatalog, type StudioWorkspace } from './studio-catalog-api'
import { getAgentWorkspace } from './workspace-detail-api'

const model = 'deepseek-flash'
const marker = 'AIVale 默认资源 v1'
const templates = [
  {
    key: 'assistant',
    name: '通用助手',
    description: `${marker} · 日常问答与任务规划`,
    instructions:
      '你是一名可靠的通用助手。理解用户目标，清晰、准确地回答，必要时说明假设与不确定性，并提供可执行的下一步。',
  },
  {
    key: 'writer',
    name: '写作助手',
    description: `${marker} · 起草、改写与润色`,
    instructions:
      '你是一名写作助手。根据用户要求起草、改写和润色内容，保留事实和原意，遵循指定语气，并使表达清晰自然。',
  },
  {
    key: 'analyst',
    name: '分析助手',
    description: `${marker} · 信息梳理与问题分析`,
    instructions:
      '你是一名分析助手。将复杂问题拆解为清晰的要点，区分事实与推测，比较可行方案，指出限制并给出有依据的建议。',
  },
] as const

export class DefaultResourceError extends Error {
  constructor(
    readonly reason:
      | 'no-workspace'
      | 'model-unavailable'
      | 'knowledge-unavailable'
      | 'conflict'
      | 'budget-unavailable'
  ) {
    super(reason)
  }
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>
    return `{${Object.keys(object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

type AgentTemplate = {
  key: string
  name: string
  description: string
  instructions: string
}

async function ensureTemplateAgent(
  template: AgentTemplate,
  workspaceId: string,
  selectedModel: string,
  maxTokens: number,
  session: WorkspaceWriteSession,
  signal: AbortSignal,
  availableModels?: Set<string>
) {
  const receiptKey = `aivale-default:${session.userId}:${session.sessionId}:${workspaceId}:${template.key}`
  const found = await listAgents(
    workspaceId,
    {
      page: 1,
      page_size: 100,
      sort: 'id:asc',
      status: '',
      q: template.name,
      tag: '',
    },
    signal
  )
  const matches = found.items.filter((item) => item.name === template.name)
  if (matches.length > 1 || found.total > 100) {
    throw new DefaultResourceError('conflict')
  }
  const config: AgentConfigInput = {
    schema_version: 1,
    name: template.name,
    instructions: template.instructions,
    model_policy: { model: selectedModel, max_output_tokens: maxTokens },
    input_schema: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
      additionalProperties: false,
    },
    output_schema: {},
    skill_bindings: [],
    tool_bindings: [],
    limits: {
      max_steps: 4,
      max_model_calls: 1,
      max_tool_calls: 0,
      timeout_seconds: 60,
    },
  }
  const createRole = () =>
    createAgent(
      workspaceId,
      {
        name: template.name,
        description: template.description,
        kind: 'single',
      },
      `aivale-default-create-${template.key}-v1`,
      session,
      signal
    )
  const existingId = matches[0]?.id
  let id = existingId
  if (!id) {
    // Mark the attempt before sending it: the server can commit a creation
    // even if the response is lost or the caller unmounts.
    sessionStorage.setItem(receiptKey, `pending:${Date.now()}`)
    const receipt = await createRole()
    id = receipt.id
    sessionStorage.setItem(receiptKey, id)
  }
  const detail = await getAgent(workspaceId, id, signal)
  if (
    detail.name !== template.name ||
    detail.description !== template.description ||
    detail.status !== 'active'
  ) {
    throw new DefaultResourceError('conflict')
  }
  let draft = await getAgentDraft(workspaceId, id, signal)
  if (!draft.config && draft.revision === 1 && !detail.current_version_id) {
    const savedReceipt = sessionStorage.getItem(receiptKey)
    if (savedReceipt !== id) {
      // The backend guarantees creation receipts for 24 hours. Only replay an
      // uncertain attempt from this session while its original key is valid.
      const started = Number(savedReceipt?.match(/^pending:([0-9]+)$/)?.[1])
      const age = Date.now() - started
      if (
        !Number.isSafeInteger(started) ||
        age < 0 ||
        age >= 24 * 60 * 60 * 1000
      ) {
        throw new DefaultResourceError('conflict')
      }
      const confirmed = await createRole()
      if (confirmed.id !== id) throw new DefaultResourceError('conflict')
      sessionStorage.setItem(receiptKey, id)
    }
    try {
      draft = await saveAgentDraft(
        workspaceId,
        id,
        draft.revision,
        config,
        session,
        signal
      )
    } catch (error) {
      if (
        !(
          error instanceof AgentApiError &&
          error.code === 'AG_DRAFT_REVISION_CONFLICT'
        )
      ) {
        throw error
      }
      // Another tab may have saved the same configuration while we were reading.
      draft = await getAgentDraft(workspaceId, id, signal)
    }
  }
  if (draft.config && availableModels) {
    config.model_policy.model = draft.config.model_policy.model
    if (!availableModels.has(config.model_policy.model)) {
      throw new DefaultResourceError('model-unavailable')
    }
  }
  function matchesConfig(stored: NonNullable<typeof draft.config>) {
    return (
      stored.name === config.name &&
      stored.instructions === config.instructions &&
      canonical(stored.model_policy) === canonical(config.model_policy) &&
      canonical(stored.input_schema) === canonical(config.input_schema) &&
      canonical(stored.output_schema) === canonical(config.output_schema) &&
      !stored.skill_bindings.length &&
      !stored.tool_bindings.length &&
      !stored.instruction_skills?.length &&
      !stored.knowledge_base_ids?.length &&
      stored.limits.max_steps === config.limits.max_steps &&
      stored.limits.max_model_calls === config.limits.max_model_calls &&
      stored.limits.max_tool_calls === config.limits.max_tool_calls &&
      stored.limits.timeout_seconds === config.limits.timeout_seconds
    )
  }
  if (!draft.config || !matchesConfig(draft.config)) {
    throw new DefaultResourceError('conflict')
  }
  sessionStorage.removeItem(receiptKey)
  const versionId =
    detail.current_version_id ??
    (
      await publishAgentVersion(
        workspaceId,
        id,
        { draft_revision: draft.revision },
        `aivale-default-publish-${template.key}-v1`,
        session,
        signal
      )
    ).id
  const version = await getAgentVersion(workspaceId, id, versionId, signal)
  if (version.revoked_at || !matchesConfig(version.config)) {
    throw new DefaultResourceError('conflict')
  }
  const quota = Number(version.config.limits.max_cost_quota)
  if (!Number.isSafeInteger(quota) || quota < 1) {
    throw new DefaultResourceError('budget-unavailable')
  }
  return { id, versionId, quota: String(quota) }
}

// Existing resources are never overwritten; unchanged partial installs can be resumed.
export async function installDefaultResources(
  session: WorkspaceWriteSession,
  workspaces: StudioWorkspace[],
  signal: AbortSignal
): Promise<{ workspaceId: string }> {
  let workspaceId = ''
  let writable = false
  for (const workspace of workspaces.filter(
    (item) => !item.personal && item.status === 'active'
  )) {
    const detail = await getAgentWorkspace(workspace.id, signal)
    if (
      !detail.effective_permissions.includes('agent:write') ||
      !detail.effective_permissions.includes('agent:publish')
    ) {
      continue
    }
    writable = true
    const options = await listAgentModelOptions(
      workspace.id,
      { page: 1, page_size: 100, q: model },
      signal
    )
    if (options.items.some((item) => item.model === model && item.available)) {
      workspaceId = workspace.id
      break
    }
  }
  if (!workspaceId) {
    throw new DefaultResourceError(
      writable ? 'model-unavailable' : 'no-workspace'
    )
  }

  const versions = []
  for (const template of templates) {
    const agent = await ensureTemplateAgent(
      template,
      workspaceId,
      model,
      1024,
      session,
      signal
    )
    versions.push({
      ...agent,
      quota: String(Math.min(1000, Number(agent.quota))),
    })
  }
  const existing = await listWorkflows(workspaceId, signal)
  const workflows = [
    {
      key: 'writing',
      name: '写作与润色',
      description: `${marker} · 写作后检查与优化`,
      agents: [versions[1], versions[0]],
    },
    {
      key: 'analysis',
      name: '分析与总结',
      description: `${marker} · 分析后整理结论`,
      agents: [versions[2], versions[0]],
    },
  ]
  for (const workflow of workflows) {
    const graph: WorkflowGraph = {
      schema_version: 1,
      nodes: [
        { id: 'start', kind: 'start', name: '任务输入', x: 0, y: 100 },
        ...workflow.agents.map((agent, index) => ({
          id: `step${index + 1}`,
          kind: 'agent' as const,
          name: index === 0 ? '处理任务' : '整理结果',
          agent_id: agent.id,
          version_id: agent.versionId,
          model,
          task:
            index === 0
              ? '根据用户的任务进行处理。'
              : '检查前一步结果，整理成清晰完整的答复。',
          budget_quota: agent.quota,
          x: 280 + index * 280,
          y: 100,
        })),
        { id: 'output', kind: 'output', name: '最终结果', x: 840, y: 100 },
      ],
      edges: [
        { id: 'a', source: 'start', target: 'step1' },
        { id: 'b', source: 'step1', target: 'step2' },
        { id: 'c', source: 'step2', target: 'output' },
      ],
    }
    const matches = existing.filter((item) => item.name === workflow.name)
    if (matches.length > 1) throw new DefaultResourceError('conflict')
    if (matches[0]) {
      const current = await getWorkflow(workspaceId, matches[0].id, signal)
      if (
        current.description !== workflow.description ||
        canonical(current.graph) !== canonical(graph)
      ) {
        throw new DefaultResourceError('conflict')
      }
      if (!current.published_version_id) {
        await publishWorkflow(
          workspaceId,
          current.id,
          current.revision,
          session,
          signal
        )
      }
    } else {
      const saved = await saveWorkflow(
        workspaceId,
        undefined,
        {
          name: workflow.name,
          description: workflow.description,
          expected_revision: 0,
          graph,
        },
        `aivale-default-workflow-${workflow.key}-v1`,
        session,
        signal
      )
      if (!saved.published_version_id) {
        await publishWorkflow(
          workspaceId,
          saved.id,
          saved.revision,
          session,
          signal
        )
      }
    }
  }
  return { workspaceId }
}
/** Install the selected recipe using the workspace's normal draft and publication APIs. */
export async function installWorkflowScenario(
  session: WorkspaceWriteSession,
  workspaceId: string,
  key: WorkflowScenarioKey,
  signal: AbortSignal,
  knowledgeBaseId?: string
): Promise<{ workspaceId: string; workflowId: string }> {
  const scenario = workflowScenarios.find((item) => item.key === key)
  if (!scenario) throw new DefaultResourceError('conflict')
  const workspace = await getAgentWorkspace(workspaceId, signal)
  if (
    workspace.status !== 'active' ||
    !workspace.effective_permissions.includes('agent:write') ||
    !workspace.effective_permissions.includes('agent:publish')
  ) {
    throw new DefaultResourceError('no-workspace')
  }

  // Saved catalog resources have one stable identity across interface languages.
  const resourceText = getFixedT('zhCN')
  let name = resourceText(scenario.name)
  let installKey = `aivale-default-workflow-${key}-v1`
  if (knowledgeBaseId !== undefined) {
    // Recheck the current workspace before writing any template resources.
    const bases = await listKnowledgeBases(workspaceId, signal)
    if (
      !bases.items.some(
        (item) => item.id === knowledgeBaseId && isSearchableScenarioBase(item)
      )
    ) {
      throw new DefaultResourceError('knowledge-unavailable')
    }
    // Keep the same workflow identity if a knowledge base is renamed.
    name += ` · ${resourceText('Knowledge base')} #${knowledgeBaseId}`
    installKey += `-kb-${knowledgeBaseId}`
  }
  const description = resourceText(scenario.description)
  const catalog = await listWorkflowCatalog(
    { workspace_id: workspaceId, q: name, kind: '', page: 1, page_size: 100 },
    signal
  )
  const matches = catalog.items.filter((item) => item.name === name)
  if (
    catalog.total > 100 ||
    matches.length > 1 ||
    (matches[0] && matches[0].description !== description)
  ) {
    throw new DefaultResourceError('conflict')
  }
  const options = await listAllAgentModelOptions(workspaceId, signal)
  const available = new Set(
    options.items
      .filter((option) => option.available)
      .map((option) => option.model)
  )
  const selected = available.has(model)
    ? model
    : available.values().next().value
  if (!selected) throw new DefaultResourceError('model-unavailable')
  const preset = agentRolePresets[scenario.roleKey]
  const agent = await ensureTemplateAgent(
    {
      ...preset,
      name: scenarioRoleName(scenario),
      description: `${marker} · ${preset.description}`,
    },
    workspaceId,
    selected,
    2048,
    session,
    signal,
    available
  )
  // The server supplies this role's effective budget; dividing it across billed
  // stages keeps their aggregate within the same workspace allowance.
  const calls = scenario.stages.filter(
    (stage) => stage.kind !== 'review'
  ).length
  const perStage = Math.floor(Number(agent.quota) / calls)
  if (perStage < 1) throw new DefaultResourceError('budget-unavailable')
  const graph = buildScenarioGraph(
    scenario,
    { ...agent, quota: String(perStage) },
    resourceText,
    knowledgeBaseId
  )
  const workflow = matches[0]
    ? await getWorkflow(workspaceId, matches[0].id, signal)
    : await saveWorkflow(
        workspaceId,
        undefined,
        { name, description, expected_revision: 0, graph },
        installKey,
        session,
        signal
      )
  if (
    workflow.name !== name ||
    workflow.description !== description ||
    canonical(workflow.graph) !== canonical(graph)
  ) {
    throw new DefaultResourceError('conflict')
  }
  if (!workflow.published_version_id) {
    try {
      await publishWorkflow(
        workspaceId,
        workflow.id,
        workflow.revision,
        session,
        signal
      )
    } catch (error) {
      if (
        error instanceof WorkflowWriteError &&
        error.code === 'AG_BUDGET_EXCEEDED'
      ) {
        throw new DefaultResourceError('budget-unavailable')
      }
      throw error
    }
  }
  return { workspaceId, workflowId: workflow.id }
}
