import type { WorkflowGraph } from './api'
import { checkInputTemplate } from './input-variables'

export type GraphIssue = { message: string; nodeId?: string }

// Editing guidance only. Publication still checks current permissions, versions, models and budgets on the server.
export function checkWorkflowGraph(graph: WorkflowGraph): GraphIssue[] {
  const issues: GraphIssue[] = []
  const starts = graph.nodes.filter((node) => node.kind === 'start')
  const outputs = graph.nodes.filter((node) => node.kind === 'output')
  if (graph.nodes.length < 3) {
    issues.push({
      message: 'Add an Agent, tool or merge node between input and output.',
    })
  }
  if (starts.length !== 1 || outputs.length !== 1) {
    issues.push({ message: 'Use exactly one task input and one final answer.' })
  }
  const ids = new Set(graph.nodes.map((node) => node.id))
  if (ids.size !== graph.nodes.length) {
    issues.push({ message: 'Each node needs a unique identifier.' })
  }
  const incoming = new Map(graph.nodes.map((node) => [node.id, 0]))
  const outgoing = new Map(graph.nodes.map((node) => [node.id, 0]))
  const routes = new Set<string>()
  const pairs = new Set<string>()
  const edgeIds = new Set<string>()
  for (const edge of graph.edges) {
    const source = graph.nodes.find((node) => node.id === edge.source)
    const pair = `${edge.source}:${edge.target}`
    if (
      !source ||
      !ids.has(edge.target) ||
      edge.source === edge.target ||
      pairs.has(pair) ||
      edgeIds.has(edge.id)
    ) {
      issues.push({
        message:
          'Remove duplicate, self-connected or missing-node connections.',
        nodeId: source?.id,
      })
      continue
    }
    pairs.add(pair)
    edgeIds.add(edge.id)
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1)
    outgoing.set(edge.source, (outgoing.get(edge.source) ?? 0) + 1)
    if (source.kind === 'router') {
      const route = `${source.id}:${edge.route}`
      if (
        !edge.route ||
        !/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/.test(edge.route) ||
        routes.has(route)
      ) {
        issues.push({
          message:
            'Give each router branch a unique label, starting with a letter.',
          nodeId: source.id,
        })
      }
      routes.add(route)
    } else if (edge.route) {
      issues.push({
        message: 'Only router connections can have branch labels.',
        nodeId: source.id,
      })
    }
  }
  for (const node of graph.nodes) {
    const templateIssue = checkInputTemplate(graph, node)
    if (templateIssue) issues.push({ message: templateIssue, nodeId: node.id })
    if (node.kind !== 'start' && !incoming.get(node.id)) {
      issues.push({
        message: 'Connect an input to this node.',
        nodeId: node.id,
      })
    }
    if (node.kind !== 'output' && !outgoing.get(node.id)) {
      issues.push({
        message: 'Connect this node to the next step.',
        nodeId: node.id,
      })
    }
    if (
      (node.kind === 'start' && incoming.get(node.id)) ||
      (node.kind === 'output' && outgoing.get(node.id))
    ) {
      issues.push({
        message:
          'Task input cannot receive connections; final answer cannot send them.',
        nodeId: node.id,
      })
    }
    if (!node.name.trim()) {
      issues.push({ message: 'Give this node a name.', nodeId: node.id })
    }
    if (['agent', 'router'].includes(node.kind)) {
      if (!node.agent_id || !node.version_id) {
        issues.push({
          message: 'Choose a published Agent for this node.',
          nodeId: node.id,
        })
      }
      if (!/^[1-9][0-9]{0,9}$/.test(node.budget_quota ?? '')) {
        issues.push({
          message: 'Set a positive quota limit for this node.',
          nodeId: node.id,
        })
      }
    }
    if (node.kind === 'tool' && !node.tool_id) {
      issues.push({ message: 'Choose a tool for this node.', nodeId: node.id })
    }
    if (node.kind === 'knowledge' && !node.knowledge_base_id) {
      issues.push({
        message: 'Choose a knowledge base for this node.',
        nodeId: node.id,
      })
    }
  }
  const queue = graph.nodes
    .filter((node) => incoming.get(node.id) === 0)
    .map((node) => node.id)
  let visited = 0
  while (queue.length) {
    const id = queue.shift()
    visited++
    for (const edge of graph.edges.filter((item) => item.source === id)) {
      const count = (incoming.get(edge.target) ?? 0) - 1
      incoming.set(edge.target, count)
      if (count === 0) queue.push(edge.target)
    }
  }
  if (visited !== graph.nodes.length) {
    issues.push({
      message: 'Remove circular connections so the workflow can finish.',
    })
  }
  return [
    ...new Map(
      issues.map((issue) => [`${issue.nodeId}:${issue.message}`, issue])
    ).values(),
  ]
}
