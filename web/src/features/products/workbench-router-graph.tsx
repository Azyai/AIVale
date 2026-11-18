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
  BookOpen,
  BrainCircuit,
  Check,
  Code2,
  FileCheck2,
  FilePenLine,
  GitBranch,
  Layers,
  Megaphone,
  MessageSquareText,
  Search,
  ShieldCheck,
} from 'lucide-react'
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react'
import { useTranslation } from 'react-i18next'

import type { JourneyPlayback } from './use-workbench-playback'
import {
  AGENT_JOURNEY_EXAMPLE,
  AGENT_JOURNEY_STEPS,
  ROUTER_GRAPH_NODES,
  type GraphNodeId,
} from './workbench-journey-data'

import './workbench-router-graph.css'

type NodeState = 'active' | 'complete' | 'waiting' | 'unselected'
type Edge = {
  id: string
  from: GraphNodeId
  to: GraphNodeId
  kind: 'route' | 'parallel' | 'join' | 'serial' | 'feedback'
}
const EDGES: Edge[] = [
  { id: 'classify', from: 'request', to: 'router', kind: 'serial' },
  {
    id: 'route-research',
    from: 'router',
    to: 'research-supervisor',
    kind: 'route',
  },
  {
    id: 'route-coding',
    from: 'router',
    to: 'coding-supervisor',
    kind: 'route',
  },
  {
    id: 'route-operations',
    from: 'router',
    to: 'operations-supervisor',
    kind: 'route',
  },
  ...(['evidence', 'product', 'analysis'] as const).flatMap((id) => [
    {
      id: `dispatch-${id}`,
      from: 'research-supervisor' as const,
      to: id,
      kind: 'parallel' as const,
    },
    {
      id: `return-${id}`,
      from: id,
      to: 'writer' as const,
      kind: 'join' as const,
    },
  ]),
  { id: 'write-review', from: 'writer', to: 'review', kind: 'serial' },
  { id: 'review-answer', from: 'review', to: 'answer', kind: 'serial' },
  { id: 'review-feedback', from: 'review', to: 'evidence', kind: 'feedback' },
]
const ICONS = {
  request: MessageSquareText,
  router: GitBranch,
  'research-supervisor': BrainCircuit,
  'coding-supervisor': Code2,
  'operations-supervisor': Megaphone,
  evidence: BookOpen,
  product: Search,
  analysis: Layers,
  writer: FilePenLine,
  review: ShieldCheck,
  answer: FileCheck2,
}
const SPECIALISTS = ['evidence', 'product', 'analysis'] as const

function visibleSpecialists(step: number, progress: number): GraphNodeId[] {
  if (step < 2) return []
  if (step > 2) return [...SPECIALISTS]
  return SPECIALISTS.filter((_, index) => progress >= 0.12 + index * 0.25)
}
function branchProgress(
  id: GraphNodeId,
  state: JourneyPlayback,
  progress: number
): number {
  if (state.step > 3) return 1
  if (state.step < 3) return 0
  const branch = AGENT_JOURNEY_EXAMPLE.events[3].parallel?.find(
    (item) => item.nodeId === id
  )
  return Math.min(1, progress / (branch?.finishAt ?? 1))
}
function nodeState(
  id: GraphNodeId,
  state: JourneyPlayback,
  progress: number
): NodeState {
  if (id === 'coding-supervisor' || id === 'operations-supervisor') {
    return 'unselected'
  }
  if (state.phase === 'complete') return 'complete'
  if (state.step === 3 && SPECIALISTS.some((item) => item === id)) {
    return branchProgress(id, state, progress) < 1 ? 'active' : 'complete'
  }
  if (AGENT_JOURNEY_STEPS[state.step].activeNodes.includes(id)) return 'active'
  if (id === 'request') return 'complete'
  if (id === 'writer' && state.step < 4) return 'waiting'
  if (id === 'review' && state.step === 6 && progress > 0.8) return 'active'
  const reached = AGENT_JOURNEY_STEPS.slice(0, state.step).some((step) =>
    step.activeNodes.includes(id)
  )
  return reached ? 'complete' : 'waiting'
}
type Box = {
  left: number
  right: number
  top: number
  bottom: number
  cx: number
  cy: number
}
function curve(
  edge: Edge,
  from: Box,
  to: Box,
  height: number,
  vertical: boolean
): string {
  if (edge.kind === 'feedback') {
    const lane = Math.max(4, to.left - 14)
    return `M ${from.cx} ${from.bottom} L ${from.cx} ${height - 10} L ${lane} ${height - 10} L ${lane} ${to.cy} L ${to.left} ${to.cy}`
  }
  if ((vertical || Math.abs(from.cx - to.cx) < 70) && to.top > from.bottom) {
    const middle = (from.bottom + to.top) / 2
    return `M ${from.cx} ${from.bottom} C ${from.cx} ${middle}, ${to.cx} ${middle}, ${to.cx} ${to.top}`
  }
  const middle = (from.right + to.left) / 2
  return `M ${from.right} ${from.cy} C ${middle} ${from.cy}, ${middle} ${to.cy}, ${to.left} ${to.cy}`
}
function usePaths(ref: RefObject<HTMLDivElement | null>, signature: string) {
  const [geometry, setGeometry] = useState<{
    width: number
    height: number
    paths: { edge: Edge; d: string }[]
  }>({ width: 1, height: 1, paths: [] })
  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    const measure = () => {
      const bounds = root.getBoundingClientRect()
      if (!bounds.width || !bounds.height) return
      const vertical =
        getComputedStyle(root).gridTemplateColumns.split(' ').length === 2
      const boxes = new Map<string, Box>()
      root
        .querySelectorAll<HTMLElement>('[data-graph-node]')
        .forEach((element) => {
          const box = element.getBoundingClientRect()
          boxes.set(element.dataset.graphNode ?? '', {
            left: box.left - bounds.left,
            right: box.right - bounds.left,
            top: box.top - bounds.top,
            bottom: box.bottom - bounds.top,
            cx: box.left - bounds.left + box.width / 2,
            cy: box.top - bounds.top + box.height / 2,
          })
        })
      const paths = EDGES.flatMap((edge) => {
        const from = boxes.get(edge.from)
        const to = boxes.get(edge.to)
        return from && to
          ? [{ edge, d: curve(edge, from, to, bounds.height, vertical) }]
          : []
      })
      setGeometry({ width: bounds.width, height: bounds.height, paths })
    }
    measure()
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(measure)
    observer?.observe(root)
    root
      .querySelectorAll('[data-graph-node]')
      .forEach((element) => observer?.observe(element))
    return () => observer?.disconnect()
  }, [ref, signature])
  return geometry
}

export function JourneyRouterGraph(props: {
  state: JourneyPlayback
  progress: number
  active: boolean
}) {
  const { t } = useTranslation()
  const rootRef = useRef<HTMLDivElement>(null)
  const arrowId = useId().replaceAll(':', '')
  const visible = visibleSpecialists(props.state.step, props.progress)
  const geometry = usePaths(
    rootRef,
    `${visible.join(',')}-${t('Adaptive Agent routing graph')}`
  )
  const renderNode = (id: GraphNodeId) => {
    const node = ROUTER_GRAPH_NODES[id]
    const status = nodeState(id, props.state, props.progress)
    const Icon = ICONS[id]
    let statusKey = 'Waiting'
    if (status === 'active') statusKey = 'Working'
    else if (status === 'complete') {
      statusKey = 'Returned'
      if (id === 'request') statusKey = 'Received'
      else if (id === 'router') statusKey = 'Routed'
      else if (id === 'research-supervisor') statusKey = 'Coordinating'
      else if (id === 'answer') statusKey = 'Delivered'
    } else if (status === 'unselected') statusKey = 'Not selected'
    else if (id === 'writer') statusKey = 'Waiting for all branches'
    return (
      <div
        key={id}
        role='group'
        aria-label={t(node.titleKey)}
        data-graph-node={id}
        data-state={status}
        className='router-node'
      >
        <div className='router-node-heading'>
          <Icon aria-hidden='true' />
          <strong>{t(node.titleKey)}</strong>
        </div>
        <p>{t(node.descriptionKey)}</p>
        {id === 'router' && props.state.step >= 1 && (
          <p className='router-intent-result'>{t('Intent: market research')}</p>
        )}
        <span className='router-node-status'>
          {status === 'complete' && <Check aria-hidden='true' />}
          {t(statusKey)}
        </span>
        {SPECIALISTS.some((item) => item === id) && props.state.step === 3 && (
          <span className='router-branch-progress' aria-hidden='true'>
            <span
              style={
                {
                  '--branch-progress': branchProgress(
                    id,
                    props.state,
                    props.progress
                  ),
                } as CSSProperties
              }
            />
          </span>
        )}
      </div>
    )
  }
  return (
    <figure
      className='journey-router-figure'
      aria-label={t('Adaptive Agent routing graph')}
      data-active={props.active}
    >
      <div className='router-legend'>
        <span>
          <i className='router-parallel-line' />
          {t('Concurrent branches')}
        </span>
        <span>
          <i className='router-serial-line' />
          {t('Sequential handoff')}
        </span>
        <span>
          <i className='router-feedback-line' />
          {t('Review feedback')}
        </span>
      </div>
      <div ref={rootRef} className='router-map'>
        <svg
          className='router-edges'
          viewBox={`0 0 ${geometry.width} ${geometry.height}`}
          aria-hidden='true'
        >
          <defs>
            <marker
              id={arrowId}
              markerWidth='7'
              markerHeight='7'
              refX='6'
              refY='3.5'
              orient='auto'
              markerUnits='strokeWidth'
            >
              <path d='M 0 0 L 7 3.5 L 0 7 z' fill='context-stroke' />
            </marker>
          </defs>
          {geometry.paths.map(({ edge, d }) => {
            const from = nodeState(edge.from, props.state, props.progress)
            const to = nodeState(edge.to, props.state, props.progress)
            let state = 'waiting'
            if (edge.kind === 'feedback') {
              if (
                props.state.step === 6 ||
                (props.state.step === 5 && props.progress > 0.45)
              ) {
                state = 'active'
              } else if (props.state.step > 6) state = 'complete'
            } else if (from !== 'unselected' && to !== 'unselected') {
              if (edge.kind === 'join' && from === 'complete') {
                state = to === 'active' ? 'active' : 'complete'
              } else if (from === 'complete' && to === 'active') {
                state = 'active'
              } else if (from === 'complete' && to === 'complete') {
                state = 'complete'
              } else if (
                edge.kind === 'parallel' &&
                props.state.step >= 2 &&
                props.state.step <= 3
              ) {
                state = 'active'
              }
            }
            return (
              <path
                key={edge.id}
                d={d}
                data-kind={edge.kind}
                data-state={state}
                markerEnd={`url(#${arrowId})`}
              />
            )
          })}
        </svg>
        <div className='router-input'>{renderNode('request')}</div>
        <div className='router-intent'>{renderNode('router')}</div>
        <div className='router-supervisors'>
          <p className='router-group-label'>{t('Route by intent')}</p>
          {renderNode('coding-supervisor')}
          {renderNode('research-supervisor')}
          {renderNode('operations-supervisor')}
        </div>
        <div className='router-assembly'>
          <p className='router-group-label'>
            {t('Assemble on demand')}
            <span>{t('Parallel specialists')}</span>
          </p>
          <div className='router-agent-slots'>
            {SPECIALISTS.map((id) => (
              <div key={id} className='router-agent-slot'>
                {visible.includes(id) ? (
                  renderNode(id)
                ) : (
                  <span className='router-empty-slot' aria-hidden='true' />
                )}
              </div>
            ))}
          </div>
          {!visible.length && (
            <p className='router-assembly-pending'>
              {t('Waiting for the Supervisor to define the subtasks.')}
            </p>
          )}
        </div>
        <div className='router-handoff'>
          <p className='router-group-label'>{t('Join, write, review')}</p>
          {renderNode('writer')}

          {renderNode('review')}
        </div>
        <div className='router-delivery'>{renderNode('answer')}</div>
      </div>
      <figcaption>
        {t(AGENT_JOURNEY_STEPS[props.state.step].titleKey)}
        {props.state.step === 5 || props.state.step === 6 ? (
          <span>{t('Targeted follow-up')}</span>
        ) : null}
      </figcaption>
    </figure>
  )
}
