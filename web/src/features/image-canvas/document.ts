import type { NodeChange, XYPosition } from '@xyflow/react'
import { nanoid } from 'nanoid'
import { z } from 'zod'

import { sceneSchema } from './whitebox/scene'

const assetId = z.string().regex(/^[0-9a-f]{64}$/)
const id = z.string().regex(/^[\w-]{1,64}$/)
const position = z.number().finite()
const side = z.number().positive().max(100000)
const prompt = z.string().max(4000)
const model = z.string().max(512)
// A recipe contains no credentials, provider links or executable job state.
const step = z.object({
  id,
  kind: z.enum(['text', 'image', 'video', 'scene']),
  model,
  prompt,
  useImage: z.boolean(),
  requireImage: z.boolean().optional(),
  requireVideo: z.boolean().optional(),
  ratio: z.string().max(12).optional(),
  resolution: z.enum(['480p', '720p', '1080p']).optional(),
  seconds: z.number().int().positive().max(3600).optional(),
  imageRole: z.enum(['first_frame', 'reference_image']).optional(),
})
export type Step = z.infer<typeof step>
const legacyStepLimit = 8
const receipt = z
  .object({
    requestId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
    startedAt: z.number().int().positive(),
  })
  .optional()
export type Receipt = z.infer<typeof receipt>
const outputs = [
  z.object({
    kind: z.literal('image'),
    receipt,
    asset: assetId,
    scene: sceneSchema.optional(),
    prompt,
    model,
  }),
  z
    .object({
      kind: z.literal('video'),
      receipt,
      taskId: z
        .string()
        .regex(/^task_[A-Za-z0-9]{32}$/)
        .optional(),
      keyId: z.number().int().positive().optional(),
      asset: assetId.optional(),
      model,
      prompt,
    })
    .refine(
      (value) =>
        value.asset
          ? !value.taskId && value.keyId === undefined
          : !!value.taskId && !!value.keyId,
      { message: 'A video requires either a task or a stored asset' }
    ),
  z.object({
    kind: z.literal('text'),
    receipt,
    text: z.string().min(1).max(8000),
    model,
    prompt,
  }),
] as const
const output = z.discriminatedUnion('kind', outputs)
const input = z.object({
  source: id,
  mode: z.enum(['auto', 'video', 'first', 'last']),
})
const generator = z.object({
  kind: z.literal('node'),
  step,
  inputs: z.array(input),
  result: output.optional(),
  stale: z.boolean().optional(),
})
export type Result = z.infer<typeof output>
export function matchesOutput(step: Step, result: Result) {
  return step.kind === 'scene'
    ? result.kind === 'image' && !!result.scene
    : step.kind === result.kind
}
export type NodeContent = z.infer<typeof generator>
export type InputLink = z.infer<typeof input>
const item = z.object({
  id,
  x: position,
  y: position,
  width: side,
  height: side,
  content: z.discriminatedUnion('kind', [
    ...outputs,
    generator,
    z.object({ kind: z.literal('note'), text: z.string().min(1).max(500) }),
  ]),
})
export function material(content: CanvasItem['content']) {
  return content.kind === 'node' ? content.result : content
}
export function displayedItem(entry: CanvasItem) {
  const content = material(entry.content)
  return content ? { ...entry, content } : undefined
}
export type DisplayedItem = NonNullable<ReturnType<typeof displayedItem>>
const board = z.object({
  id,
  name: z.string().max(64),
  items: z.array(item),
  workflow: z.array(step).max(legacyStepLimit).optional(),
})
export const canvasDocument = z
  .object({
    version: z.literal(1),
    active: id,
    boards: z.array(board).min(1),
    assets: z.array(assetId),
  })
  .refine((value) => {
    const ids = value.boards.map((entry) => entry.id)
    const assets = new Set(value.assets)
    return (
      ids.includes(value.active) &&
      ids.length === new Set(ids).size &&
      value.boards.every(
        ({ items }) =>
          items.length === new Set(items.map((entry) => entry.id)).size &&
          items.every(({ id, content }) => {
            const resource = material(content)
            if (resource?.kind === 'image' && !assets.has(resource.asset)) {
              return false
            }
            return (
              content.kind !== 'node' ||
              (content.step.id === id &&
                (!content.result ||
                  matchesOutput(content.step, content.result)))
            )
          })
      )
    )
  })

export type CanvasItem = z.infer<typeof item>
export type VideoClip = Extract<CanvasItem['content'], { kind: 'video' }>
export type Board = z.infer<typeof board>
export type Drawing = Pick<CanvasItem, 'width' | 'height' | 'content'>
export type Album = Pick<z.infer<typeof canvasDocument>, 'boards' | 'active'>
export type Editor = {
  album: Album
  past: CanvasItem[][]
  future: CanvasItem[][]
  moving: boolean
}

export function newBoard(name = ''): Board {
  return { id: nanoid(), name, items: [] }
}

export function startEditing(boards: Board[], active: string): Editor {
  return { album: { boards, active }, past: [], future: [], moving: false }
}

export function currentBoard(state: Editor): Board {
  return (
    state.album.boards.find((entry) => entry.id === state.album.active) ??
    state.album.boards[0]
  )
}

export function updateBoard(state: Editor, change: Partial<Board>): Editor {
  const { active, boards } = state.album
  return {
    ...state,
    album: {
      active,
      boards: boards.map((entry) =>
        entry.id === active ? { ...entry, ...change } : entry
      ),
    },
  }
}

export function edit(
  state: Editor,
  items: CanvasItem[],
  moving = false
): Editor {
  const previous = currentBoard(state).items
  if (items === previous) return state
  return {
    ...updateBoard(state, { items }),
    moving,
    past: state.moving ? state.past : [...state.past.slice(-29), previous],
    future: [],
  }
}

export function travel(state: Editor, direction: 'past' | 'future'): Editor {
  const items = state[direction].at(-1)
  if (!items) return state
  const other = direction === 'past' ? 'future' : 'past'
  return {
    ...updateBoard(state, { items }),
    moving: false,
    [direction]: state[direction].slice(0, -1),
    [other]: [...state[other], currentBoard(state).items],
  }
}

export function changeGeometry(state: Editor, changes: NodeChange[]): Editor {
  let moving = false
  let updated = false
  const items = currentBoard(state).items.map((entry) => {
    let next = entry
    for (const change of changes) {
      if (!('id' in change) || change.id !== entry.id) continue
      if (change.type === 'position' && change.position) {
        next = { ...next, ...change.position }
        moving ||= Boolean(change.dragging)
      }
      if (
        change.type === 'dimensions' &&
        change.setAttributes &&
        change.dimensions
      ) {
        next = { ...next, ...change.dimensions }
        moving ||= Boolean(change.resizing)
      }
    }
    updated ||= next !== entry
    return next
  })
  if (updated) return edit(state, items, moving)
  if (
    state.moving &&
    changes.some(
      (change) => change.type === 'dimensions' && change.resizing === false
    )
  ) {
    return { ...state, moving: false }
  }
  return state
}

// Keep images restorable across saves until they leave the session's undo history.
export function snapshot(state: Editor): z.infer<typeof canvasDocument> {
  const assets = new Set<string>()
  const layers = [
    ...state.album.boards.map((b) => b.items),
    ...state.past,
    ...state.future,
  ]
  for (const entries of layers) {
    for (const { content } of entries) {
      const source = material(content)
      if (source?.kind === 'image') {
        assets.add(source.asset)
        if (source.scene?.referenceAsset) {
          assets.add(source.scene.referenceAsset)
        }
      } else if (source?.kind === 'video' && source.asset) {
        assets.add(source.asset)
      }
    }
  }
  return { version: 1, ...state.album, assets: [...assets] }
}

export function placeDrawing(
  drawing: Drawing,
  center: XYPosition,
  others: CanvasItem[],
  itemId: string
): CanvasItem {
  const result = {
    ...drawing,
    id: itemId,
    x: Math.round(center.x - drawing.width / 2),
    y: Math.round(center.y - drawing.height / 2),
  }
  for (const other of [...others].sort((a, b) => a.x - b.x)) {
    if (
      result.y + result.height + 20 <= other.y ||
      result.y >= other.y + other.height + 20
    ) {
      continue
    }
    if (
      result.x + result.width + 20 > other.x &&
      result.x < other.x + other.width + 20
    ) {
      result.x = other.x + other.width + 32
    }
  }
  return result
}

export const fitOptions = {
  padding: { top: '135px', bottom: '254px', left: '84px', right: '48px' },
  maxZoom: 1.2,
} as const
