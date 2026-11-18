import { randomUUID } from '@/lib/random-id'
import {
  applyNodeChanges,
  applyEdgeChanges,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import {
  ArrowRight,
  Bot,
  BookOpen,
  Check,
  GitBranch,
  GitMerge,
  LoaderCircle,
  MessageSquare,
  Settings2,
  Wrench,
  UserRoundCheck,
  X,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Canvas } from '@/components/ai-elements/canvas'
import {
  Node as NodeCard,
  NodeHeader,
  NodeTitle,
  NodeContent,
} from '@/components/ai-elements/node'
import { Button } from '@/components/ui/button'

import type { WorkflowGraph, WorkflowRun } from './api'
import { statusKeys } from './constants'

type GraphNode = Node<{
  name: string
  kind: string
  status?: string
  configure: () => void
  preview: boolean
  execution: boolean
}>
const icons = {
  start: MessageSquare,
  agent: Bot,
  router: GitBranch,
  join: GitMerge,
  output: ArrowRight,
  tool: Wrench,
  review: UserRoundCheck,
  knowledge: BookOpen,
}

function AgentNode(props: NodeProps<GraphNode>) {
  const { t } = useTranslation()
  const Icon = icons[props.data.kind as keyof typeof icons] ?? Bot
  const status = props.data.status
  let actionLabel = 'Configure'
  if (props.data.preview) actionLabel = 'View step'
  if (props.data.execution) actionLabel = 'View result'
  if (status === 'waiting_review') actionLabel = 'Review content'
  return (
    <NodeCard
      handles={{
        target: props.data.kind !== 'start',
        source: props.data.kind !== 'output',
      }}
      className={`workflow-node ${props.selected ? 'is-selected' : ''}`}
      data-status={status}
    >
      <NodeHeader className='workflow-node-heading'>
        <Icon size={18} aria-hidden='true' />
        <NodeTitle>{props.data.name}</NodeTitle>
      </NodeHeader>
      <NodeContent className='workflow-node-status'>
        {status === 'running' && (
          <LoaderCircle
            className='motion-safe:animate-spin'
            size={13}
            aria-hidden='true'
          />
        )}
        {status === 'succeeded' && <Check size={13} aria-hidden='true' />}
        {status === 'failed' && <X size={13} aria-hidden='true' />}
        {status
          ? t(statusKeys[status])
          : t(
              {
                start: 'Task input',
                agent: 'Published Agent',
                router: 'Intent routing',
                join: 'Merge results',
                output: 'Final answer',
                tool: 'Built-in tool',
                review: 'Human review',
                knowledge: 'Knowledge retrieval',
              }[props.data.kind] ?? 'Agent'
            )}
      </NodeContent>
      <Button
        variant='ghost'
        className='workflow-node-config nodrag nopan'
        aria-label={t(
          props.data.preview || props.data.execution
            ? 'View {{name}}'
            : 'Configure {{name}}',
          { name: props.data.name }
        )}
        onClick={(event) => {
          event.stopPropagation()
          props.data.configure()
        }}
      >
        <Settings2 size={16} />
        {t(actionLabel)}
      </Button>
    </NodeCard>
  )
}
const nodeTypes = { workflow: AgentNode }
export function WorkflowCanvas(props: {
  graph: WorkflowGraph
  run?: WorkflowRun
  selected?: string
  onSelect: (id: string) => void
  onChange?: (graph: WorkflowGraph, group?: string) => void
  onChangeEnd?: () => void
  preview?: boolean
}) {
  const onSelect = props.onSelect
  const [selectedEdges, setSelectedEdges] = useState<string[]>([])
  const nodes: GraphNode[] = useMemo(
    () =>
      props.graph.nodes.map((node) => ({
        id: node.id,
        type: 'workflow',
        position: { x: node.x, y: node.y },
        selected: props.selected === node.id,
        data: {
          name: node.name,
          kind: node.kind,
          status: props.run?.nodes[node.id]?.status,
          configure: () => onSelect(node.id),
          preview: Boolean(props.preview),
          execution: Boolean(props.run),
        },
      })),
    [props.graph, props.selected, props.run, props.preview, onSelect]
  )
  const edges = useMemo(
    () =>
      props.graph.edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.route,
        interactionWidth: 36,
        selected: selectedEdges.includes(edge.id),
        animated: props.run?.nodes[edge.target]?.status === 'running',
      })),
    [props.graph.edges, props.run, selectedEdges]
  )
  return (
    <div className='workflow-canvas'>
      <Canvas
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        nodesDraggable={Boolean(props.onChange)}
        nodesConnectable={Boolean(props.onChange)}
        elementsSelectable
        panOnDrag
        selectionOnDrag={false}
        minZoom={props.preview ? 0.25 : 0.65}
        maxZoom={1.8}
        fitView
        defaultViewport={{ x: 48, y: 100, zoom: 0.9 }}
        connectionRadius={40}
        connectOnClick
        fitViewOptions={{
          padding: 0.08,
          minZoom: props.preview ? 0.25 : 0.65,
          maxZoom: 1,
        }}
        onNodeDragStop={props.onChangeEnd}
        onPaneClick={() => {
          props.onSelect('')
          setSelectedEdges([])
        }}
        onNodeClick={(_event, node) => props.onSelect(node.id)}
        onNodesChange={(changes) => {
          const selection = changes.find(
            (change) => change.type === 'select' && change.selected
          )
          if (selection && 'id' in selection) props.onSelect(selection.id)
          if (!props.onChange) return
          changes = changes.filter(
            (change) => change.type === 'position' || change.type === 'remove'
          )
          if (changes.length === 0) return
          const updated = applyNodeChanges(
            changes.filter(
              (change) =>
                change.type !== 'remove' ||
                !['start', 'output'].includes(
                  props.graph.nodes.find((node) => node.id === change.id)
                    ?.kind ?? ''
                )
            ),
            nodes
          )
          props.onChange(
            {
              ...props.graph,
              nodes: props.graph.nodes
                .filter((node) => updated.some((item) => item.id === node.id))
                .map((node) => {
                  const item = updated.find((item) => item.id === node.id)
                  return item
                    ? { ...node, x: item.position.x, y: item.position.y }
                    : node
                }),
              edges: props.graph.edges.filter(
                (edge) =>
                  updated.some((node) => node.id === edge.source) &&
                  updated.some((node) => node.id === edge.target)
              ),
            },
            changes.every((change) => change.type === 'position')
              ? 'move-nodes'
              : undefined
          )
        }}
        onEdgesChange={(changes) => {
          const selection = changes.filter((change) => change.type === 'select')
          if (selection.length) {
            setSelectedEdges((current) => {
              const next = new Set(current)
              for (const change of selection) {
                if (change.selected) next.add(change.id)
                else next.delete(change.id)
              }
              return [...next]
            })
          }
          changes = changes.filter((change) => change.type === 'remove')
          if (changes.length === 0) return
          if (props.onChange) {
            const updated = applyEdgeChanges(changes, edges)
            props.onChange({
              ...props.graph,
              edges: props.graph.edges.filter((edge) =>
                updated.some((item) => item.id === edge.id)
              ),
            })
          }
        }}
        onConnect={(connection) => {
          if (
            !props.onChange ||
            !connection.source ||
            !connection.target ||
            connection.source === connection.target ||
            props.graph.edges.length >= 32 ||
            props.graph.edges.some(
              (edge) =>
                edge.source === connection.source &&
                edge.target === connection.target
            )
          ) {
            return
          }
          props.onChange({
            ...props.graph,
            edges: [
              ...props.graph.edges,
              {
                id: `edge_${randomUUID().slice(0, 8)}`,
                source: connection.source,
                target: connection.target,
                ...(props.graph.nodes.find(
                  (node) => node.id === connection.source
                )?.kind === 'router'
                  ? { route: connection.target }
                  : {}),
              },
            ],
          })
        }}
      />
    </div>
  )
}
