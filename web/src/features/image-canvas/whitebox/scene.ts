import { nanoid } from 'nanoid'
import { z } from 'zod'

export const kinds = ['person', 'box', 'sphere', 'cylinder', 'cone'] as const
export const ratios = ['4:3', '16:9', '9:16', '1:1'] as const
export const joints = [
  'torso',
  'head',
  'leftShoulder',
  'leftElbow',
  'leftWrist',
  'rightShoulder',
  'rightElbow',
  'rightWrist',
  'leftHip',
  'leftKnee',
  'leftAnkle',
  'rightHip',
  'rightKnee',
  'rightAnkle',
] as const
export const objectLimit = 24
export const neutral: Triple = [0, 0, 0]

const vector = (low: number, high: number) => {
  const n = z.number().min(low).max(high)
  return z.tuple([n, n, n])
}
const angles = vector(-180, 180)
const item = z.strictObject({
  id: z.string().regex(/^[a-zA-Z0-9_-]{12}$/),
  kind: z.enum(kinds),
  position: vector(-25, 25),
  rotation: angles,
  scale: vector(0.05, 8),
  pose: z.partialRecord(z.enum(joints), angles),
})

export const sceneSchema = z.strictObject({
  version: z.literal(1),
  objects: z
    .array(item)
    .max(objectLimit)
    .refine(
      (items) => new Set(items.map((entry) => entry.id)).size === items.length
    ),
  ratio: z.enum(ratios),
  light: z.number().min(-180).max(180),
  camera: z.strictObject({
    position: vector(-200, 200),
    target: vector(-50, 50),
    fov: z.number().min(15).max(85),
  }),
})

export type WhiteScene = z.infer<typeof sceneSchema>
export type Item = WhiteScene['objects'][number]
export type Joint = (typeof joints)[number]
export type Triple = [number, number, number]
export type Mode = 'translate' | 'rotate' | 'scale' | 'pose'
export type Selection = { index: number; joint: Joint; mode: Mode }

export const poses: Record<
  'stand' | 'walk' | 'sit' | 'run' | 'wave' | 'spread',
  Item['pose']
> = {
  stand: {
    leftShoulder: [4, 0, 9],
    rightShoulder: [4, 0, -9],
    leftElbow: [-12, 0, 0],
    rightElbow: [-12, 0, 0],
  },
  walk: {
    head: [-3, 10, 0],
    torso: [5, -12, 0],
    leftShoulder: [21, 0, 10],
    rightShoulder: [-24, 0, -9],
    leftElbow: [-12, 0, 0],
    rightElbow: [-20, 0, 0],
    leftHip: [-26, 0, 2],
    leftKnee: [24, 0, 0],
    leftAnkle: [2, 0, 0],
    rightHip: [15, 0, -2],
    rightKnee: [18, 0, 0],
    rightAnkle: [-8, 0, 0],
  },
  sit: {
    torso: [6, 0, 0],
    head: [-4, 0, 0],
    leftShoulder: [-15, 0, 12],
    rightShoulder: [-15, 0, -12],
    leftElbow: [-61, 0, 0],
    rightElbow: [-61, 0, 0],
    leftHip: [-90, 6, 0],
    rightHip: [-90, -6, 0],
    leftKnee: [90, 0, 0],
    rightKnee: [90, 0, 0],
  },
  run: {
    torso: [19, -10, 0],
    head: [-16, 8, 0],
    leftShoulder: [28, 0, 14],
    rightShoulder: [-69, 0, -15],
    leftElbow: [-65, 0, 0],
    rightElbow: [-79, 0, 0],
    leftHip: [-70, 0, 0],
    leftKnee: [71, 0, 0],
    rightHip: [21, 0, 0],
    rightKnee: [58, 0, 0],
    rightAnkle: [-26, 0, 0],
  },
  wave: {
    head: [0, -10, -8],
    leftShoulder: [0, 0, 13],
    leftElbow: [-16, 0, 0],
    rightShoulder: [-5, 15, -112],
    rightElbow: [-12, 0, -63],
    rightWrist: [0, 0, 8],
  },
  spread: { leftShoulder: [0, 0, 90], rightShoulder: [0, 0, -90] },
}

export function makeItem(kind: Item['kind'], x = 0): Item {
  return {
    id: nanoid(12),
    kind,
    position: [x, kind === 'person' ? 0.96 : 0.5, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    pose: kind === 'person' ? poses.stand : {},
  }
}

export function newScene(): WhiteScene {
  return {
    version: 1,
    ratio: '4:3',
    light: -47,
    camera: { position: [1.65, 1.42, 3.35], target: [0, 0.93, 0], fov: 36 },
    objects: [
      {
        ...makeItem('person'),
        pose: poses.walk,
        position: [0, 0.92, 0],
        rotation: [0, -16, 0],
      },
    ],
  }
}

export function outputSize(ratio: WhiteScene['ratio']): [number, number] {
  const [w, h] = ratio.split(':').map(Number)
  const scale = 1536 / Math.max(w, h)
  return [w * scale, h * scale]
}

export function values(item: Item, selection: Selection): Triple {
  if (selection.mode === 'pose') return item.pose[selection.joint] ?? neutral
  if (selection.mode === 'translate') return item.position
  if (selection.mode === 'rotate') return item.rotation
  return item.scale
}

export function transform(
  item: Item,
  selection: Selection,
  value: Triple
): Item {
  if (selection.mode === 'pose') {
    return { ...item, pose: { ...item.pose, [selection.joint]: value } }
  }
  if (selection.mode === 'translate') return { ...item, position: value }
  if (selection.mode === 'rotate') return { ...item, rotation: value }
  return { ...item, scale: value }
}
