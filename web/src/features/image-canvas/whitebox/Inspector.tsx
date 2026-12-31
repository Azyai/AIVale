import {
  Camera,
  CopyPlus,
  Pause,
  Play,
  Plus,
  X,
  Move3d,
  PersonStanding,
  Rotate3d,
  Scaling,
  Trash2,
  ArrowDownToLine,
} from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
} from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import {
  joints,
  kinds,
  objectLimit,
  poses,
  transform,
  values,
  type Item,
  type Selection,
  type Triple,
  type WhiteScene,
} from './scene'
import type { Direction } from './stage'
import { useKindLabels } from './use-kind-labels'

function Range(props: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  degree?: boolean
  change: (v: number) => void
}) {
  const { i18n } = useTranslation()
  const id = useId()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  return (
    <div className='flex h-7 items-center gap-3 text-xs'>
      <span id={id} className='text-muted-foreground shrink-0'>
        {props.label}
      </span>
      <Slider
        value={[props.value]}
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        aria-labelledby={id}
        className='min-w-8 flex-1'
        onValueChange={(v) => props.change(typeof v === 'number' ? v : v[0])}
      />
      <span className='w-11 text-end tabular-nums'>
        {formatNumber(props.value, locale)}
        {props.degree && '°'}
      </span>
    </div>
  )
}

type InspectorProps = {
  scene: WhiteScene
  selection: Selection
  select: (selected: Selection) => void
  update: (scene: WhiteScene, key?: string) => void
  changeItem: (item: Item, key?: string) => void
  duplicate: () => void
  remove: () => void
  ground: (item: Item) => void
  fit: (view: Direction) => void
  playhead: number
  playing: boolean
  togglePlayback: () => void
  setPlayhead: (time: number) => void
  addKeyframe: () => void
  removeKeyframe: (time: number) => void
}

function AnimationPanel(props: InspectorProps) {
  const { t } = useTranslation()
  const animation = props.scene.animation ?? {
    fps: 24,
    duration: 5,
    keyframes: [],
  }
  const keyframes = [...animation.keyframes].sort((a, b) => a.time - b.time)
  return (
    <div className='border-t pt-3'>
      <div className='mb-2 flex items-center justify-between gap-2 text-sm font-medium'>
        <span>{t('Animation')}</span>
        <span className='text-muted-foreground text-xs'>
          {keyframes.length} {t('keyframes')}
        </span>
      </div>
      <div className='mb-2 grid grid-cols-2 gap-2'>
        <label className='text-muted-foreground text-xs'>
          {t('White model name')}
          <Input
            className='mt-1 h-8 text-xs'
            value={props.scene.name ?? ''}
            maxLength={80}
            placeholder={t('Untitled white model')}
            onChange={(event) =>
              props.update({ ...props.scene, name: event.target.value }, 'name')
            }
          />
        </label>
        <label className='text-muted-foreground text-xs'>
          {t('Duration')}
          <Input
            className='mt-1 h-8 text-xs'
            type='number'
            min={0.1}
            max={3600}
            step={0.1}
            value={animation.duration}
            onChange={(event) => {
              const duration = Number(event.target.value)
              if (!Number.isFinite(duration)) return
              props.update(
                {
                  ...props.scene,
                  animation: {
                    ...animation,
                    duration: Math.max(0.1, Math.min(3600, duration)),
                  },
                },
                'duration'
              )
            }}
          />
        </label>
      </div>
      <div className='flex items-center gap-2'>
        <Button
          size='icon-sm'
          variant='outline'
          title={props.playing ? t('Pause animation') : t('Play animation')}
          aria-label={
            props.playing ? t('Pause animation') : t('Play animation')
          }
          aria-pressed={props.playing}
          onClick={props.togglePlayback}
        >
          {props.playing ? <Pause /> : <Play />}
        </Button>
        <Slider
          value={[props.playhead]}
          min={0}
          max={animation.duration}
          step={0.01}
          aria-label={t('Animation timeline')}
          className='min-w-0 flex-1'
          onValueChange={(value) =>
            props.setPlayhead(typeof value === 'number' ? value : value[0])
          }
        />
        <span className='text-muted-foreground w-16 text-end text-xs tabular-nums'>
          {props.playhead.toFixed(2)}s
        </span>
      </div>
      <div className='mt-2 flex flex-wrap gap-1'>
        {keyframes.map((frame) => (
          <div key={frame.time} className='flex items-center'>
            <Button
              size='sm'
              variant={
                Math.abs(frame.time - props.playhead) < 0.01
                  ? 'default'
                  : 'outline'
              }
              className='h-7 rounded-e-none px-2 text-xs'
              onClick={() => props.setPlayhead(frame.time)}
            >
              {frame.time.toFixed(2)}s
            </Button>
            <Button
              size='icon-xs'
              variant='outline'
              title={t('Remove keyframe')}
              aria-label={t('Remove keyframe')}
              className='h-7 rounded-s-none border-s-0'
              onClick={() => props.removeKeyframe(frame.time)}
            >
              <X />
            </Button>
          </div>
        ))}
        <Button
          size='sm'
          variant='ghost'
          className='h-7 px-2 text-xs'
          onClick={props.addKeyframe}
        >
          <Plus />
          {t('Keyframe')}
        </Button>
      </div>
      {!keyframes.length && (
        <p className='text-muted-foreground mt-2 text-xs'>
          {t('Add keyframes to animate the white model and camera.')}
        </p>
      )}
    </div>
  )
}

function Pose(props: InspectorProps) {
  const { t } = useTranslation()
  const labels = {
    torso: t('Torso'),
    head: t('Head'),
    leftShoulder: t('Left shoulder'),
    rightShoulder: t('Right shoulder'),
    leftElbow: t('Left elbow'),
    rightElbow: t('Right elbow'),
    leftWrist: t('Left wrist'),
    rightWrist: t('Right wrist'),
    leftHip: t('Left hip'),
    rightHip: t('Right hip'),
    leftKnee: t('Left knee'),
    rightKnee: t('Right knee'),
    leftAnkle: t('Left ankle'),
    rightAnkle: t('Right ankle'),
  }
  const choices = {
    stand: t('Stand'),
    walk: t('Walk'),
    sit: t('Sit'),
    run: t('Run'),
    wave: t('Wave'),
    spread: t('T-pose'),
  }
  const current = props.selection
  const item = props.scene.objects[current.index]
  return (
    <div className='space-y-2'>
      <div className='grid grid-cols-3 gap-1'>
        {Object.entries(poses).map(([key, pose]) => (
          <Button
            key={key}
            size='sm'
            variant='outline'
            onClick={() => props.ground({ ...item, pose })}
          >
            {choices[key as keyof typeof choices]}
          </Button>
        ))}
      </div>
      <Select
        value={current.joint}
        onValueChange={(joint) => {
          if (joint) props.select({ ...current, joint })
        }}
      >
        <SelectTrigger
          size='sm'
          aria-label={t('Select joint')}
          className='w-full'
        >
          {labels[current.joint]}
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {joints.map((joint) => (
              <SelectItem key={joint} value={joint}>
                {labels[joint]}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <p className='text-muted-foreground text-xs'>
        {t('Select a body part to rotate it.')}
      </p>
    </div>
  )
}

function TransformPanel(props: InspectorProps) {
  const { t, i18n } = useTranslation()
  const names = useKindLabels()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const s = props.selection
  const item = props.scene.objects[s.index]
  if (!item) {
    return (
      <p className='text-muted-foreground text-sm'>
        {t('Add an object to start.')}
      </p>
    )
  }
  const modes = [
    ['translate', Move3d, t('Move')],
    ['rotate', Rotate3d, t('Rotate object')],
    ['scale', Scaling, t('Scale')],
    ['pose', PersonStanding, t('Pose')],
  ] as const
  const vector = values(item, s)
  const angles = s.mode === 'rotate' || s.mode === 'pose'
  let min = -180,
    max = 180
  if (s.mode === 'translate') {
    min = -25
    max = 25
  }
  if (s.mode === 'scale') {
    min = 0.05
    max = 8
  }
  return (
    <>
      <div className='flex gap-1'>
        <Select
          value={s.index}
          onValueChange={(index) => {
            if (index != null) props.select({ ...s, index })
          }}
        >
          <SelectTrigger
            size='sm'
            className='min-w-0 flex-1'
            aria-label={t('Select object')}
          >
            {names[item.kind]} {formatNumber(s.index + 1, locale)}
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {props.scene.objects.map((entry, index) => (
                <SelectItem key={entry.id} value={index}>
                  {names[entry.kind]} {formatNumber(index + 1, locale)}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Button
          variant='ghost'
          size='icon'
          title={t('Drop to floor')}
          aria-label={t('Drop to floor')}
          onClick={() => props.ground(item)}
        >
          <ArrowDownToLine />
        </Button>
        <Button
          variant='ghost'
          size='icon'
          title={t('Duplicate item')}
          aria-label={t('Duplicate item')}
          disabled={props.scene.objects.length >= objectLimit}
          onClick={props.duplicate}
        >
          <CopyPlus />
        </Button>
        <Button
          variant='destructive'
          size='icon'
          title={t('Delete')}
          aria-label={t('Delete')}
          onClick={props.remove}
        >
          <Trash2 />
        </Button>
      </div>
      {item.kind !== 'person' && (
        <div className='flex items-center gap-3 text-xs'>
          <span className='text-muted-foreground'>{t('Replace')}</span>
          <Select
            value={item.kind}
            onValueChange={(kind) => {
              if (kind && kind !== item.kind) {
                props.changeItem({ ...item, kind })
              }
            }}
          >
            <SelectTrigger
              className='min-w-0 flex-1'
              size='sm'
              aria-label={t('Replace')}
            >
              {names[item.kind]}
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {kinds
                  .filter((kind) => kind !== 'person')
                  .map((kind) => (
                    <SelectItem key={kind} value={kind}>
                      {names[kind]}
                    </SelectItem>
                  ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      )}
      <div className='bg-muted grid grid-cols-4 gap-1 rounded-lg p-1'>
        {modes.map(([mode, Icon, label]) => (
          <Button
            key={mode}
            size='sm'
            aria-pressed={s.mode === mode}
            className='h-auto min-h-12 min-w-0 flex-col gap-1 px-0.5 py-1 text-xs whitespace-normal'
            disabled={mode === 'pose' && item.kind !== 'person'}
            variant={s.mode === mode ? 'default' : 'ghost'}
            onClick={() => props.select({ ...s, mode })}
          >
            <Icon />
            {label}
          </Button>
        ))}
      </div>
      {s.mode === 'pose' && <Pose {...props} />}
      <div>
        {(['X', 'Y', 'Z'] as const).map((axis, index) => (
          <Range
            key={axis}
            min={min}
            max={max}
            degree={angles}
            step={angles ? 1 : 0.01}
            label={axis}
            value={vector[index]}
            change={(v) => {
              const next: Triple = [...vector]
              next[index] = v
              props.changeItem(
                transform(item, s, next),
                [s.index, s.mode, s.joint, axis].join('-')
              )
            }}
          />
        ))}
      </div>
    </>
  )
}

export function Inspector(props: InspectorProps) {
  const { t } = useTranslation()
  const value = props.scene
  return (
    <aside className='flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto px-1 pb-2 md:px-3'>
      <TransformPanel {...props} />
      <AnimationPanel {...props} />
      <div className='border-t pt-3'>
        <div className='mb-2 flex items-center gap-2 text-sm font-medium'>
          <Camera size={15} />
          {t('Camera')}
        </div>
        <div className='mb-2 grid grid-cols-3 gap-1'>
          {(
            [
              ['front', t('Front view')],
              ['side', t('Side view')],
              ['top', t('Top view')],
            ] as const
          ).map(([view, label]) => (
            <Button
              key={view}
              variant='outline'
              size='sm'
              className='h-auto min-h-7 px-1 text-xs whitespace-normal'
              onClick={() => props.fit(view)}
            >
              {label}
            </Button>
          ))}
        </div>
        <Range
          label={t('Field of view')}
          degree
          min={15}
          max={85}
          value={value.camera.fov}
          change={(fov) =>
            props.update({ ...value, camera: { ...value.camera, fov } }, 'fov')
          }
        />
        <Range
          label={t('Light direction')}
          degree
          min={-180}
          max={180}
          value={value.light}
          change={(light) => props.update({ ...value, light }, 'light')}
        />
      </div>
    </aside>
  )
}
