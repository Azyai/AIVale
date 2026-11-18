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
  createAgent,
  getAgent,
  getAgentDraft,
  listAgentModelOptions,
  listAgents,
  saveAgentDraft,
} from './agents/api'
import { getAgentVersion, publishAgentVersion } from './agents/release-api'
import type { AgentConfigInput } from './agents/schemas'
import {
  getWorkflow,
  listWorkflows,
  publishWorkflow,
  saveWorkflow,
  type WorkflowGraph,
} from './collaboration/api'
import type { WorkspaceWriteSession } from './lib/workspace-write-transport'
import type { StudioWorkspace } from './studio-catalog-api'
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
    readonly reason: 'no-workspace' | 'model-unavailable' | 'conflict'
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

  const versions: { id: string; versionId: string; quota: string }[] = []
  for (const template of templates) {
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
      model_policy: { model, max_output_tokens: 1024 },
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
    let id: string
    let versionId: string | null = null
    if (matches[0]) {
      const detail = await getAgent(workspaceId, matches[0].id, signal)
      if (
        detail.description !== template.description ||
        detail.status !== 'active'
      ) {
        throw new DefaultResourceError('conflict')
      }
      id = detail.id
      versionId = detail.current_version_id
      let draft = await getAgentDraft(workspaceId, id, signal)
      if (
        !draft.config &&
        draft.revision === 1 &&
        !versionId &&
        sessionStorage.getItem(receiptKey) === id
      ) {
        draft = await saveAgentDraft(
          workspaceId,
          id,
          draft.revision,
          config,
          session,
          signal
        )
        sessionStorage.removeItem(receiptKey)
      }
      if (
        !draft.config ||
        draft.config.name !== config.name ||
        draft.config.instructions !== config.instructions ||
        canonical(draft.config.model_policy) !==
          canonical(config.model_policy) ||
        canonical(draft.config.input_schema) !==
          canonical(config.input_schema) ||
        canonical(draft.config.output_schema) !==
          canonical(config.output_schema) ||
        draft.config.skill_bindings.length ||
        draft.config.tool_bindings.length ||
        draft.config.instruction_skills?.length ||
        draft.config.limits.max_steps !== 4 ||
        draft.config.limits.max_model_calls !== 1 ||
        draft.config.limits.max_tool_calls !== 0 ||
        draft.config.limits.timeout_seconds !== 60
      ) {
        throw new DefaultResourceError('conflict')
      }
      if (!versionId) {
        const result = await publishAgentVersion(
          workspaceId,
          id,
          { draft_revision: draft.revision },
          `aivale-default-publish-${template.key}-v1`,
          session,
          signal
        )
        versionId = result.id
      }
    } else {
      const draft = await createAgent(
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
      id = draft.id
      sessionStorage.setItem(receiptKey, id)
      const saved = await saveAgentDraft(
        workspaceId,
        id,
        draft.revision,
        config,
        session,
        signal
      )
      sessionStorage.removeItem(receiptKey)
      const published = await publishAgentVersion(
        workspaceId,
        id,
        { draft_revision: saved.revision },
        `aivale-default-publish-${template.key}-v1`,
        session,
        signal
      )
      versionId = published.id
    }
    const version = await getAgentVersion(workspaceId, id, versionId, signal)
    if (
      version.revoked_at ||
      version.config.model_policy.model !== model ||
      version.config.instructions !== template.instructions
    ) {
      throw new DefaultResourceError('conflict')
    }
    const quota = Math.min(1000, Number(version.config.limits.max_cost_quota))
    if (!Number.isSafeInteger(quota) || quota < 1) {
      throw new DefaultResourceError('conflict')
    }
    versions.push({ id, versionId, quota: String(quota) })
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
