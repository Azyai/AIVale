import type { WorkflowGraph, WorkflowNode } from './api'

export function inputSources(graph: WorkflowGraph, nodeId: string) {
  const ids = new Set<string>()
  const queue = [nodeId]
  while (queue.length) {
    const target = queue.shift()
    for (const edge of graph.edges) {
      if (edge.target === target && !ids.has(edge.source)) {
        ids.add(edge.source)
        queue.push(edge.source)
      }
    }
  }
  return graph.nodes.filter((node) => ids.has(node.id) && node.id !== nodeId)
}

export function checkInputTemplate(
  graph: WorkflowGraph,
  node: WorkflowNode
): string | undefined {
  const template = node.input_template
  if (template === undefined) return
  if (node.kind === 'knowledge' && !template.trim()) {
    return 'Enter a query or insert an input variable.'
  }
  if (node.kind === 'start' || node.tool_input !== undefined) {
    return 'Choose one input mode for this node.'
  }
  if (
    new TextEncoder().encode(template).length > 32768 ||
    template.includes('\0')
  ) {
    return 'Keep the input template within 32 KiB and remove null characters.'
  }
  const sources = new Set(
    inputSources(graph, node.id).map((source) => source.id)
  )
  let remaining = template
  let count = 0
  while (remaining.includes('{{')) {
    remaining = remaining.slice(remaining.indexOf('{{') + 2)
    const end = remaining.indexOf('}}')
    if (end === -1 || ++count > 64) {
      return 'Use complete variable markers, with no more than 64 references.'
    }
    const selector = remaining.slice(0, end).trim()
    if (selector !== 'input') {
      const match = /^nodes\.([a-zA-Z][a-zA-Z0-9_-]{0,47})\.output\??$/.exec(
        selector
      )
      if (!match) {
        return 'Insert a task input or node output from the variable picker.'
      }
      if (!sources.has(match[1])) {
        return 'A referenced node is no longer upstream. Reconnect it or replace the variable.'
      }
    }
    remaining = remaining.slice(end + 2)
  }
}
