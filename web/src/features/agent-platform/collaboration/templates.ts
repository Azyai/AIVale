import type { AgentSummary } from '../agents/schemas'
import {
  workflowGraphSchema,
  type WorkflowGraph,
  type WorkflowNode,
} from './api'
import { checkWorkflowGraph } from './graph-checks'

export const emptyGraph: WorkflowGraph = {
  schema_version: 1,
  nodes: [
    { id: 'start', kind: 'start', name: 'Task input', x: 0, y: 100 },
    { id: 'output', kind: 'output', name: 'Final answer', x: 340, y: 100 },
  ],
  edges: [],
}

export const textToolsTemplate: WorkflowGraph = {
  schema_version: 1,
  nodes: [
    { ...emptyGraph.nodes[0], y: 100 },
    {
      id: 'trim',
      kind: 'tool',
      name: 'Trim whitespace',
      tool_id: 'trim',
      x: 300,
      y: 100,
    },
    {
      id: 'unique',
      kind: 'tool',
      name: 'Remove duplicate lines',
      tool_id: 'lines-unique',
      x: 600,
      y: 100,
    },
    { ...emptyGraph.nodes[1], x: 900, y: 100 },
  ],
  edges: [
    { id: 'a', source: 'start', target: 'trim' },
    { id: 'b', source: 'trim', target: 'unique' },
    { id: 'c', source: 'unique', target: 'output' },
  ],
}
export function teamTemplate(
  agents: AgentSummary[],
  labels: [string, string, string]
): WorkflowGraph {
  const worker = (
    index: number,
    id: string,
    x: number,
    y: number
  ): WorkflowNode => {
    const agent = agents[index % agents.length]
    if (!agent?.current_version_id) {
      throw new Error('A published Agent is required')
    }
    return {
      id,
      kind: 'agent',
      name: labels[index],
      agent_id: agent.id,
      version_id: agent.current_version_id,
      task: labels[index],
      budget_quota: '10000',
      x,
      y,
    }
  }
  return {
    schema_version: 1,
    nodes: [
      { ...emptyGraph.nodes[0], y: 150 },
      worker(0, 'research', 280, 20),
      worker(1, 'review', 280, 270),
      worker(2, 'synthesis', 590, 150),
      { ...emptyGraph.nodes[1], x: 900, y: 150 },
    ],
    edges: [
      { id: 'a', source: 'start', target: 'research' },
      { id: 'b', source: 'start', target: 'review' },
      { id: 'c', source: 'research', target: 'synthesis' },
      { id: 'd', source: 'review', target: 'synthesis' },
      { id: 'e', source: 'synthesis', target: 'output' },
    ],
  }
}

export function generatedGraph(
  text: string,
  agents: AgentSummary[]
): WorkflowGraph {
  const raw = text
    .trim()
    .replace(/^```(?:json)?\s*/, '')
    .replace(/\s*```$/, '')
  const graph = workflowGraphSchema.parse(JSON.parse(raw))
  const ids = new Set(graph.nodes.map((node) => node.id))
  if (
    ids.size !== graph.nodes.length ||
    graph.nodes.filter((node) => node.kind === 'start').length !== 1 ||
    graph.nodes.filter((node) => node.kind === 'output').length !== 1
  ) {
    throw new Error('Invalid graph')
  }
  for (const node of graph.nodes) {
    if (
      ['agent', 'router'].includes(node.kind) &&
      !agents.some(
        (agent) =>
          agent.id === node.agent_id &&
          agent.current_version_id === node.version_id
      )
    ) {
      throw new Error('Unknown Agent')
    }
  }
  const counts = new Map(graph.nodes.map((node) => [node.id, 0]))
  for (const edge of graph.edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) {
      throw new Error('Unknown node')
    }
    counts.set(edge.target, (counts.get(edge.target) ?? 0) + 1)
  }
  const queue = graph.nodes
    .filter((node) => counts.get(node.id) === 0)
    .map((node) => node.id)
  let visited = 0
  while (queue.length) {
    const id = queue.shift()
    visited++
    for (const edge of graph.edges.filter((item) => item.source === id)) {
      counts.set(edge.target, (counts.get(edge.target) ?? 0) - 1)
      if (counts.get(edge.target) === 0) queue.push(edge.target)
    }
  }
  if (visited !== graph.nodes.length) throw new Error('Cyclic graph')
  if (checkWorkflowGraph(graph).length) throw new Error('Incomplete workflow')
  return graph
}
