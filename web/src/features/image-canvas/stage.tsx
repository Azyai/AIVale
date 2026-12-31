import {
  NodeResizer,
  Handle,
  Position,
  MarkerType,
  type Edge,
  type Node,
  type NodeProps,
  type NodeChange,
} from '@xyflow/react'
import { memo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Canvas } from '@/components/ai-elements/canvas'

import { Connection, type ConnectionData } from './connection'
import {
  fitOptions,
  displayedItem,
  type DisplayedItem,
  type Board,
  type CanvasItem,
} from './document'
import { Generator } from './generator'
import { outputKind, inputKind } from './graph'
import { CanvasImage } from './images'
import type { Workflow } from './use-workflow'
import { VideoPlayer } from './video-player'

type ImageNode = Node<{
  userId: number
  flow: Workflow
  content: CanvasItem['content']
}>

const Artwork = memo(function Artwork(props: NodeProps<ImageNode>) {
  const { t } = useTranslation()
  const { content, userId, flow } = props.data
  if (content.kind === 'node') {
    return <Generator userId={userId} flow={flow} data={content} />
  }
  return (
    <>
      <NodeResizer
        isVisible={props.selected && !flow.locked}
        keepAspectRatio={content.kind === 'image' || content.kind === 'video'}
        minWidth={64}
        minHeight={48}
        maxWidth={10000}
        maxHeight={10000}
        color='var(--ic-action)'
      />
      <Handle
        position={Position.Right}
        type='source'
        className={flow.enabled ? '' : 'invisible'}
      />
      {content.kind === 'image' && content.scene && (
        <span className='ic-scene-label'>{t('3D white model')}</span>
      )}
      {content.kind === 'image' && (
        <div className='ic-art'>
          <CanvasImage
            key={content.asset}
            userId={userId}
            asset={content.asset}
            alt={content.prompt || t('Uploaded image')}
          />
        </div>
      )}
      {content.kind === 'video' && (
        <div className='ic-clip'>
          <div className='truncate px-3 py-1 text-xs'>{content.model}</div>
          <VideoPlayer
            key={content.taskId ?? content.asset}
            clip={content}
            userId={userId}
          />
        </div>
      )}
      {content.kind === 'text' && (
        <div className='ic-note ic-copy'>{content.text}</div>
      )}
      {content.kind === 'note' && <div className='ic-note'>{content.text}</div>}
    </>
  )
})
const nodeTypes = { artwork: Artwork }
const edgeTypes = { wire: Connection }

export function Stage(props: {
  board: Board
  flow: Workflow
  userId: number
  hand: boolean
  selected?: string
  select: (id?: string) => void
  open: (entry: DisplayedItem) => void
  change: (changes: NodeChange[]) => void
}) {
  const { t } = useTranslation()
  const { flow } = props
  const [initialFit] = useState(() => props.board.items.length > 0)
  const edges: Edge<ConnectionData>[] = []
  const nodes = props.board.items.map((item) => {
    const { content } = item
    let ariaLabel
    if (content.kind === 'node') {
      const { step } = content
      ariaLabel = step.prompt || step.model || t('Workflow')
      for (const { source, mode } of content.inputs) {
        const src = flow.byId.get(source)
        if (!src) continue
        const kind = inputKind(src.content, step, mode)
        const video = kind === 'first' || kind === 'last' || kind === 'video'
        edges.push({
          id: `${source}:${item.id}`,
          type: 'wire',
          selectable: false,
          focusable: false,
          source,
          target: item.id,
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: 'var(--ic-action)',
          },
          data: {
            flow,
            mode: video ? kind : undefined,
            allowVideo: outputKind(content) === 'video',
          },
        })
      }
    } else if (content.kind === 'note' || content.kind === 'text') {
      ariaLabel = content.text
    } else ariaLabel = content.prompt || t('Uploaded image')
    return {
      id: item.id,
      type: 'artwork',
      position: { x: item.x, y: item.y },
      width: item.width,
      height: item.height,
      selected: item.id === props.selected,
      data: { content, userId: props.userId, flow },
      ariaLabel,
    }
  })
  return (
    <Canvas
      aria-label={t('Infinite canvas')}
      showControls={false}
      nodes={nodes}
      edges={edges}
      edgeTypes={edgeTypes}
      elevateEdgesOnSelect={false}
      onConnect={({ source, target }) => flow.connect(source, target)}
      onlyRenderVisibleElements={nodes.length > 30}
      elevateNodesOnSelect={false}
      nodeTypes={nodeTypes}
      nodesDraggable={!props.hand && !flow.locked}
      nodesConnectable={!props.hand && !flow.locked && flow.enabled}
      elementsSelectable={!props.hand}
      nodesFocusable={!props.hand}
      deleteKeyCode={null}
      multiSelectionKeyCode={null}
      selectionKeyCode={null}
      selectionOnDrag={false}
      panOnDrag
      panOnScroll={false}
      minZoom={0.05}
      maxZoom={6}
      fitView={initialFit}
      fitViewOptions={fitOptions}
      onPaneClick={() => props.select()}
      onNodeClick={(_event, node) => {
        if (!props.hand) props.select(node.id)
      }}
      onNodeDoubleClick={(event, node) => {
        if (props.hand || flow.locked) return
        const entry = flow.byId.get(node.id)
        if (!entry) return
        if (entry.content.kind === 'node') {
          if (
            event.target instanceof Element &&
            event.target.closest('header')
          ) {
            flow.zoom(node.id)
          }
          return
        }
        const effective = displayedItem(entry)
        if (effective) props.open(effective)
      }}
      onNodesChange={(changes) => {
        const selected = changes.find(
          (change) => change.type === 'select' && change.selected
        )
        if (selected && 'id' in selected) props.select(selected.id)
        props.change(changes)
      }}
    />
  )
}
