import { t } from 'i18next'
import { nanoid } from 'nanoid'

import {
  material,
  matchesOutput,
  type CanvasItem,
  type Board,
  type NodeContent,
  type Step,
  type InputLink,
  type Result,
} from './document'
import type { Plan, StepInput } from './workflow'

export const nodeWidth = 360
export const nodeGap = 140
export const dragType = 'application/x-aivale-node'

export function makeNode(
  step: Step,
  x: number,
  y: number,
  inputs: InputLink[] = []
): CanvasItem {
  return {
    id: step.id,
    x,
    y,
    width: nodeWidth,
    height: { video: 462, scene: 446, text: 388, image: 388 }[step.kind],
    content: { kind: 'node', step: { ...step, useImage: true }, inputs },
  }
}

export function upgradeBoard(board: Board): Board {
  if (!board.workflow?.length) return board
  let text: string | undefined
  let image: string | undefined
  const items = [...board.items]
  const ids = new Set(items.map((i) => i.id))
  let x = items.length
    ? Math.max(...items.map((i) => i.x + i.width)) + nodeGap
    : 0
  for (const step of board.workflow) {
    const inputs: InputLink[] = []
    if (text) inputs.push({ source: text, mode: 'auto' })
    if (image && step.useImage) inputs.push({ source: image, mode: 'auto' })
    const id = ids.has(step.id) ? nanoid() : step.id
    ids.add(id)
    items.push(
      makeNode(
        { ...step, id, requireImage: !!step.requireImage && !image },
        x,
        0,
        inputs
      )
    )
    if (step.kind === 'text') text = id
    if (step.kind === 'image') image = id
    x += nodeWidth + nodeGap
  }
  return { ...board, workflow: undefined, items }
}

export function outputKind(content: CanvasItem['content']) {
  if (content.kind === 'node') {
    return content.step.kind === 'scene' ? 'image' : content.step.kind
  }
  return content.kind === 'note' ? 'text' : content.kind
}

export function inputKind(
  source: CanvasItem['content'],
  step: Step,
  mode: InputLink['mode']
): StepInput['kind'] {
  const kind = outputKind(source)
  if (kind !== 'video') return kind
  if (mode === 'first' || mode === 'last') return mode
  return step.kind === 'video' ? 'video' : 'last'
}

export function downstream(items: CanvasItem[], id: string) {
  const children = new Map<string, string[]>()
  for (const item of items) {
    if (item.content.kind !== 'node') continue
    for (const { source } of item.content.inputs) {
      const targets = children.get(source) ?? []
      targets.push(item.id)
      children.set(source, targets)
    }
  }
  const seen = new Set([id])
  for (const parent of seen) {
    for (const target of children.get(parent) ?? []) seen.add(target)
  }
  return seen
}

export function canLink(items: CanvasItem[], source: string, target: string) {
  const dest = items.find((item) => item.id === target)?.content
  return (
    dest?.kind === 'node' &&
    source !== target &&
    items.some((item) => item.id === source) &&
    !dest.inputs.some((i) => i.source === source) &&
    !downstream(items, target).has(source)
  )
}

// Invalidate only descendants. A layout change never invalidates a paid result.
export function changeItem(
  items: CanvasItem[],
  id: string,
  content?: CanvasItem['content']
) {
  const affected = downstream(items, id)
  return items
    .filter((item) => content || item.id !== id)
    .map((item) => {
      if (item.id === id && content) return { ...item, content }
      const c = item.content
      if (c.kind !== 'node' || !affected.has(item.id)) return item
      const inputs = content
        ? c.inputs
        : c.inputs.filter((i) => i.source !== id)
      if (!c.result && inputs.length === c.inputs.length) return item
      return { ...item, content: { ...c, inputs, stale: !!c.result } }
    })
}

export function editNode(
  items: CanvasItem[],
  id: string,
  patch: (c: NodeContent) => NodeContent
) {
  const c = items.find((item) => item.id === id)?.content
  if (c?.kind !== 'node') return items
  return changeItem(items, id, { ...patch(c), stale: !!c.result })
}

export function saveResult(items: CanvasItem[], id: string, result: Result) {
  const c = items.find((item) => item.id === id)?.content
  if (c?.kind !== 'node' || !matchesOutput(c.step, result)) return items
  return changeItem(items, id, { ...c, result, stale: false })
}

export function setLink(
  items: CanvasItem[],
  source: string,
  target: string,
  mode?: InputLink['mode']
) {
  const src = items.find((item) => item.id === source)
  const dest = items.find((item) => item.id === target)?.content
  if (!src || dest?.kind !== 'node') return items
  if (dest.inputs.some((i) => i.source === source && i.mode === mode)) {
    return items
  }
  const existing = dest.inputs.some((i) => i.source === source)
  if (!existing && (!mode || !canLink(items, source, target))) return items
  return editNode(items, target, (c) => {
    let inputs = c.inputs.filter((i) => i.source !== source)
    if (mode) {
      inputs = existing
        ? c.inputs.map((i) => (i.source === source ? { source, mode } : i))
        : [...c.inputs, { source, mode }]
    }
    const image =
      mode &&
      ['first', 'last', 'image'].includes(inputKind(src.content, c.step, mode))
    return {
      ...c,
      inputs,
      step: image ? { ...c.step, requireImage: false } : c.step,
    }
  })
}

// Freeze the graph at review time. Cached outputs are leaves of the execution
// graph, including accepted video tasks that have not finished rendering yet.
export function compilePlan(
  items: CanvasItem[],
  keyId: number,
  urls: Map<string, string>,
  target?: string
): Plan {
  const { steps, inputs, all, nodes } = topology(items, target)
  const required = new Set<string>()
  if (target) required.add(target)
  else {
    for (const id of nodes) {
      const c = all.get(id)
      if (c?.kind === 'node' && (!c.result || c.stale)) required.add(id)
    }
  }
  for (const id of required) {
    for (const link of inputs.get(id) ?? []) {
      if (!link.value) required.add(link.source)
    }
  }
  return {
    steps: steps.filter((step) => required.has(step.id)),
    keyId,
    inputs,
    urls,
  }
}
function topology(items: CanvasItem[], target?: string) {
  const all = new Map(items.map((item) => [item.id, item.content]))
  const nodes = new Set<string>()
  if (target) nodes.add(target)
  else {
    for (const [id, c] of all) {
      if (c.kind === 'node') nodes.add(id)
    }
  }
  const inputs = new Map<string, StepInput[]>()
  const children = new Map<string, string[]>()
  const remaining = new Map<string, number>()
  const queue: string[] = []
  for (const id of nodes) {
    const c = all.get(id)
    if (c?.kind !== 'node') {
      throw new Error(t('Check the workflow connections.'))
    }
    const seen = new Set<string>()
    let count = 0
    const links: StepInput[] = []
    for (const { source, mode } of c.inputs) {
      const src = all.get(source)
      if (!src || seen.has(source)) {
        throw new Error(t('Check the workflow connections.'))
      }
      seen.add(source)
      const pending =
        src.kind === 'node' && (!src.result || src.stale || source === target)
      if (src.kind === 'node') {
        nodes.add(source)
        count++
        const targets = children.get(source) ?? []
        targets.push(id)
        children.set(source, targets)
      }
      links.push({
        kind: inputKind(src, c.step, mode),
        source,
        value: pending ? undefined : material(src),
      })
    }
    inputs.set(id, links)
    remaining.set(id, count)
    if (!count) queue.push(id)
  }
  const steps: Step[] = []
  for (const id of queue) {
    const c = all.get(id)
    if (c?.kind !== 'node') {
      throw new Error(t('Check the workflow connections.'))
    }
    steps.push(c.step)
    for (const next of children.get(id) ?? []) {
      const count = (remaining.get(next) ?? 0) - 1
      remaining.set(next, count)
      if (!count) queue.push(next)
    }
  }
  if (steps.length !== nodes.size) {
    throw new Error(t('Circular connections are not allowed.'))
  }
  return { steps, inputs, all, nodes }
}

// Preserve the layer order and the paid results while arranging sources to the
// left of their consumers. Leave unrelated drawings and notes where they are.
export function arrangeWorkflow(items: CanvasItem[]) {
  const { steps, inputs } = topology(items)
  if (!steps.length) return items
  const levels = new Map<string, number>()
  for (const step of steps) {
    let level = 0
    for (const link of inputs.get(step.id) ?? []) {
      const source = levels.get(link.source) ?? 0
      levels.set(link.source, source)
      level = Math.max(level, source + 1)
    }
    levels.set(step.id, level)
  }
  const columns: CanvasItem[][] = []
  let left = Infinity,
    top = Infinity
  const others: CanvasItem[] = []
  for (const item of items) {
    const level = levels.get(item.id)
    if (level === undefined) {
      others.push(item)
      continue
    }
    left = Math.min(left, item.x)
    top = Math.min(top, item.y)
    ;(columns[level] ??= []).push(item)
  }
  const sizes = columns.map((column) => ({
    width: Math.max(...column.map((i) => i.width)),
    height: column.reduce((height, item) => height + item.height + 70, -70),
  }))
  const height = Math.max(...sizes.map((s) => s.height))
  const width = sizes.reduce((w, s) => w + s.width + nodeGap, -nodeGap)
  let x = left
  for (const other of others.sort((a, b) => a.x - b.x)) {
    if (other.y >= top + height + 40 || other.y + other.height + 40 <= top) {
      continue
    }
    if (other.x < x + width + 40 && other.x + other.width + 40 > x) {
      x = other.x + other.width + nodeGap
    }
  }
  const placed = new Map<string, CanvasItem>()
  for (const [index, column] of columns.entries()) {
    let y = top + (height - sizes[index].height) / 2
    for (const item of column.sort((a, b) => a.y - b.y)) {
      placed.set(item.id, {
        ...item,
        x: x + (sizes[index].width - item.width) / 2,
        y,
      })
      y += item.height + 70
    }
    x += sizes[index].width + nodeGap
  }
  return items.map((i) => placed.get(i.id) ?? i)
}

export function attachReference(
  items: CanvasItem[],
  image: CanvasItem,
  id: string
) {
  const target = items.find((i) => i.id === id)
  if (target?.content.kind !== 'node') return items
  const x = target.x - nodeGap - image.width
  let y = target.y + (target.height - image.height) / 2
  for (const item of [...items].sort((a, b) => a.y - b.y)) {
    if (item.x >= x + image.width + 20 || item.x + item.width + 20 <= x) {
      continue
    }
    if (item.y < y + image.height + 20 && item.y + item.height + 20 > y) {
      y = item.y + item.height + 32
    }
  }
  return setLink([...items, { ...image, x, y }], image.id, id, 'auto')
}

export function updateScene(
  items: CanvasItem[],
  id: string,
  result: Extract<Result, { kind: 'image' }>,
  recover = false
) {
  const original = items.find((item) => item.id === id)
  if (!original || !result.scene) return items
  if (original.content.kind === 'node') {
    if (original.content.step.kind !== 'scene') return items
    // Editing the render must never replace the generator or clear changed inputs.
    return changeItem(items, id, {
      ...original.content,
      step:
        original.content.stale && !recover
          ? original.content.step
          : { ...original.content.step, ratio: result.scene.ratio },
      result,
      stale: !recover && original.content.stale,
    })
  }
  const [w, h] = result.scene.ratio.split(':').map(Number)
  return changeItem(items, id, result).map((item) =>
    item.id === id
      ? { ...item, height: Math.min(100000, (item.width * h) / w) }
      : item
  )
}
