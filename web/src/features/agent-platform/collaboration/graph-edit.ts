import { randomUUID } from '@/lib/random-id'

import type { WorkflowGraph, WorkflowNode } from './api'
import { inputSources } from './input-variables'

export function canConnectNodes(
  graph: WorkflowGraph,
  source: string,
  target: string
) {
  const from = graph.nodes.find((node) => node.id === source)
  const to = graph.nodes.find((node) => node.id === target)
  return Boolean(
    from &&
    to &&
    from.kind !== 'output' &&
    to.kind !== 'start' &&
    source !== target &&
    graph.edges.length < 32 &&
    !graph.edges.some(
      (edge) => edge.source === source && edge.target === target
    ) &&
    !inputSources(graph, source).some((ancestor) => ancestor.id === target)
  )
}

function edgeBetween(source: string, target: string) {
  return { id: `edge_${randomUUID().slice(0, 8)}`, source, target }
}

export function connectNodes(
  graph: WorkflowGraph,
  source: string,
  target: string
): WorkflowGraph {
  if (!canConnectNodes(graph, source, target)) return graph
  const edge: WorkflowGraph['edges'][number] = edgeBetween(source, target)
  if (graph.nodes.find((node) => node.id === source)?.kind === 'router') {
    const labels = new Set(
      graph.edges
        .filter((item) => item.source === source)
        .map((item) => item.route)
    )
    edge.route = target
    for (let index = 1; labels.has(edge.route); index++) {
      edge.route = `branch_${index}`
    }
  }
  return { ...graph, edges: [...graph.edges, edge] }
}

// Only splice an ordinary step into a single unambiguous chain. Branches,
// incomplete graphs and explicitly mapped answers keep their existing wiring.
export function appendWorkflowNode(
  graph: WorkflowGraph,
  node: WorkflowNode
): WorkflowGraph {
  const added = { ...graph, nodes: [...graph.nodes, node] }
  const start = graph.nodes.find((item) => item.kind === 'start')
  const output = graph.nodes.find((item) => item.kind === 'output')
  if (
    !start ||
    !output ||
    output.input_template !== undefined ||
    added.nodes.some(
      (item) => item.kind === 'router' || item.kind === 'join'
    ) ||
    graph.nodes.filter(
      (item) => item.kind === 'start' || item.kind === 'output'
    ).length !== 2
  ) {
    return added
  }
  let tail = start
  const blank = graph.nodes.length === 2 && graph.edges.length === 0
  if (!blank) {
    const singleChain =
      graph.edges.length === graph.nodes.length - 1 &&
      !graph.edges.some((edge) => edge.route) &&
      inputSources(graph, output.id).length === graph.nodes.length - 1 &&
      graph.nodes.every(
        (item) =>
          item.kind === 'start' ||
          graph.edges.filter((edge) => edge.target === item.id).length === 1
      )
    if (!singleChain) return added
    const incoming = graph.edges.find((edge) => edge.target === output.id)
    const previous = graph.nodes.find((item) => item.id === incoming?.source)
    if (!previous) return added
    tail = previous
  }
  const x = Math.max(output.x, tail.x + 320)
  if (x + 320 > 100000) return added
  // Preserve the node's source data; auto-layout only the new step and answer.
  return {
    ...graph,
    nodes: [
      ...graph.nodes.map((item) =>
        item.id === output.id ? { ...output, x: x + 320 } : item
      ),
      { ...node, x, y: output.y },
    ],
    edges: [
      ...graph.edges.filter((edge) => edge.target !== output.id),
      edgeBetween(tail.id, node.id),
      edgeBetween(node.id, output.id),
    ],
  }
}
