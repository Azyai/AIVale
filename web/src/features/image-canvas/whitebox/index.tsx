import {
  Box,
  Camera,
  Circle,
  Cone,
  Cylinder,
  LoaderCircle,
  PersonStanding,
  Redo2,
  Undo2,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
} from '@/components/ui/select'
import { handleServerError } from '@/lib/handle-server-error'

import { createDirector } from './controls'
import { Inspector } from './Inspector'
import {
  kinds,
  makeItem,
  newScene,
  objectLimit,
  outputSize,
  ratios,
  sampleScene,
  sceneFrame,
  sceneSchema,
  type Item,
  type Selection,
  type WhiteScene,
} from './scene'
import { useKindLabels } from './use-kind-labels'
import { Viewport } from './Viewport'

type Props = {
  initial?: WhiteScene
  reference?: Blob
  onReferenceUpload?: (file: File) => Promise<string>
  onClose: () => void
  onRender: (scene: WhiteScene, file: File) => Promise<void>
  onRenderAnimation?: (scene: WhiteScene, file: File) => Promise<void>
}

const icons = {
  person: PersonStanding,
  sphere: Circle,
  cylinder: Cylinder,
  box: Box,
  cone: Cone,
}
const first: Selection = { index: 0, mode: 'translate', joint: 'torso' }

function useScene(initial?: WhiteScene) {
  const [history, setHistory] = useState(() => ({
    list: [initial ?? newScene()],
    index: 0,
    key: '',
  }))
  const update = useCallback((next: WhiteScene, key = '') => {
    setHistory((prev) => {
      if (JSON.stringify(prev.list[prev.index]) === JSON.stringify(next)) {
        return prev
      }
      const batch = key && key === prev.key
      const list = prev.list.slice(0, prev.index + (batch ? 0 : 1)).slice(-50)
      list.push(next)
      return { list, index: list.length - 1, key }
    })
  }, [])
  const move = (offset: number) =>
    setHistory((prev) => ({
      ...prev,
      index: Math.max(0, Math.min(prev.list.length - 1, prev.index + offset)),
      key: '',
    }))
  return {
    scene: history.list[history.index],
    update,
    move,
    undo: history.index > 0,
    redo: history.index < history.list.length - 1,
  }
}

export default function WhiteboxEditor(props: Props) {
  const { t } = useTranslation()
  const names = useKindLabels()
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const studio = useRef<ReturnType<typeof createDirector> | null>(null)
  const playheadRef = useRef(0)
  const [active, select] = useState(first)
  const [grid, setGrid] = useState(true)
  const [preview, setPreview] = useState(false)
  const [playhead, setPlayhead] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [referenceOverride, setReferenceOverride] = useState<Blob>()
  const [busy, setBusy] = useState(false)
  const [offline, setOffline] = useState(false)
  const [discard, setDiscard] = useState(false)
  const { scene, update, move, undo, redo } = useScene(props.initial)
  const objects = scene.objects
  const index = Math.min(active.index, objects.length - 1)
  const item = objects[index]
  const mode =
    active.mode === 'pose' && item?.kind !== 'person'
      ? 'translate'
      : active.mode
  const selection: Selection = { ...active, index, mode }
  const animation = scene.animation ?? {
    fps: 24,
    duration: 5,
    keyframes: [],
  }

  useEffect(() => {
    if (!host) return
    try {
      studio.current = createDirector(host, update, select)
    } catch {
      setOffline(true)
    }
    return () => {
      studio.current?.dispose()
      studio.current = null
    }
  }, [host, update])

  useEffect(() => {
    setPlayhead((value) => Math.min(value, animation.duration))
  }, [animation.duration])

  useEffect(() => {
    playheadRef.current = playhead
  }, [playhead])

  useEffect(() => {
    if (!playing) return
    let frame = 0
    const started = performance.now() - playheadRef.current * 1000
    const tick = (now: number) => {
      const next = (now - started) / 1000
      if (next >= animation.duration) {
        setPlayhead(animation.duration)
        setPlaying(false)
        return
      }
      setPlayhead(next)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [animation.duration, playing])

  useEffect(() => {
    studio.current?.update(
      playing ? sampleScene(scene, playhead) : scene,
      { index, mode, joint: active.joint },
      grid,
      preview
    )
  }, [host, scene, index, mode, active.joint, grid, preview, playhead, playing])

  const full = objects.length >= objectLimit
  function add(entry: Item) {
    if (full) return
    const position = [...entry.position] as Item['position']
    const side = objects.length % 2 === 0 ? -1 : 1
    if (entry === item) position[0] += side * 0.86
    else if (objects.length) {
      position[0] = scene.camera.target[0] + side * 0.88
      position[2] =
        scene.camera.target[2] - Math.floor((objects.length - 1) / 2) * 0.95
    }
    position[0] = Math.max(-25, Math.min(25, position[0]))
    position[2] = Math.max(-25, Math.min(25, position[2]))
    const id = entry === item ? makeItem(item.kind).id : entry.id
    update({ ...scene, objects: [...objects, { ...entry, position, id }] })
    select({ ...first, index: objects.length })
  }
  function remove() {
    update({ ...scene, objects: objects.filter((_, i) => i !== index) })
    select({ ...first, index: Math.max(0, index - 1) })
  }
  function changeItem(next: Item, key?: string) {
    const list = [...objects]
    list[index] = next
    update({ ...scene, objects: list }, key)
  }
  function addKeyframe() {
    const frames = animation.keyframes.filter(
      (frame) => frame.time !== playhead
    )
    update(
      {
        ...scene,
        animation: {
          ...animation,
          keyframes: [...frames, sceneFrame(scene, playhead)].sort(
            (a, b) => a.time - b.time
          ),
        },
      },
      `keyframe-${playhead}`
    )
  }
  function removeKeyframe(time: number) {
    update({
      ...scene,
      animation: {
        ...animation,
        keyframes: animation.keyframes.filter((frame) => frame.time !== time),
      },
    })
  }
  async function render() {
    if (busy || !studio.current || !objects.length) return
    setBusy(true)
    try {
      const snapshot = sceneSchema.parse(scene)
      const file = await studio.current.render()
      await props.onRender(snapshot, file)
    } catch (error) {
      handleServerError(error, t('Could not render the scene.'))
    } finally {
      setBusy(false)
    }
  }
  async function renderAnimation() {
    if (busy || !studio.current || !objects.length) return
    setBusy(true)
    try {
      const snapshot = sceneSchema.parse(scene)
      const file = await studio.current.renderAnimation(snapshot)
      await props.onRenderAnimation?.(snapshot, file)
    } catch (error) {
      handleServerError(error, t('Could not render the reference video.'))
    } finally {
      setBusy(false)
    }
  }
  async function uploadReference(file: File) {
    if (!props.onReferenceUpload) return
    try {
      const asset = await props.onReferenceUpload(file)
      setReferenceOverride(file)
      update({ ...scene, referenceAsset: asset })
    } catch (error) {
      handleServerError(error, t('Could not load the image.'))
    }
  }
  function close() {
    if (busy) return
    if (undo) setDiscard(true)
    else props.onClose()
  }

  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) close()
        }}
        title={t('3D director')}
        contentClassName='gap-3 p-3 sm:max-w-6xl sm:p-5'
        contentHeight='min(73dvh, 750px)'
        bodyClassName='flex h-full flex-col gap-3'
        footerClassName='flex-row flex-wrap items-center justify-between sm:-mx-5 sm:-mb-5 sm:justify-between sm:px-5 sm:py-3'
        footer={
          <>
            <div className='flex items-center gap-2'>
              <Select
                value={scene.ratio}
                disabled={busy || offline}
                onValueChange={(ratio) => {
                  if (ratio) update({ ...scene, ratio })
                }}
              >
                <SelectTrigger size='sm' aria-label={t('Aspect ratio')}>
                  {scene.ratio}
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {ratios.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <span className='text-muted-foreground hidden font-mono text-xs sm:inline'>
                {outputSize(scene.ratio).join(' × ')} PNG
              </span>
            </div>
            <Button
              className='ic-director-render'
              onClick={() => void render()}
              disabled={!objects.length || busy || offline}
            >
              {busy ? <LoaderCircle className='animate-spin' /> : <Camera />}
              {busy ? t('Rendering…') : t('Render to canvas')}
            </Button>
            <Button
              variant='outline'
              onClick={() => void renderAnimation()}
              disabled={
                !objects.length || busy || offline || !props.onRenderAnimation
              }
              title={t('Export the animation as a reference video')}
            >
              {t('Reference video')}
            </Button>
          </>
        }
      >
        {offline && (
          <p role='alert' className='text-destructive'>
            {t('Enable WebGL 2 to use the 3D director.')}
          </p>
        )}
        <div
          inert={busy || offline}
          className='flex min-h-0 flex-1 flex-col gap-3'
        >
          <div className='flex shrink-0 items-center gap-1 overflow-x-auto'>
            {kinds.map((kind) => {
              const Icon = icons[kind]
              return (
                <Button
                  key={kind}
                  variant='outline'
                  size='sm'
                  className='min-h-9'
                  data-kind={kind}
                  title={names[kind]}
                  aria-label={names[kind]}
                  disabled={full}
                  onClick={() => add(makeItem(kind))}
                >
                  <Icon />
                  <span className='hidden sm:inline'>{names[kind]}</span>
                </Button>
              )
            })}
            {full && <small>{t('Object limit reached')}</small>}
            <Button
              className='ms-auto'
              size='icon-lg'
              variant='ghost'
              disabled={!undo}
              title={t('Undo change')}
              aria-label={t('Undo change')}
              onClick={() => move(-1)}
            >
              <Undo2 />
            </Button>
            <Button
              size='icon-lg'
              variant='ghost'
              disabled={!redo}
              title={t('Redo change')}
              aria-label={t('Redo change')}
              onClick={() => move(1)}
            >
              <Redo2 />
            </Button>
          </div>
          <div className='flex min-h-0 flex-1 flex-col gap-3 md:grid md:grid-cols-[minmax(0,1fr)_17.5rem] md:grid-rows-[minmax(0,1fr)]'>
            <Viewport
              host={setHost}
              reference={referenceOverride ?? props.reference}
              referenceAsset={scene.referenceAsset}
              uploadReference={
                props.onReferenceUpload ? uploadReference : undefined
              }
              grid={grid}
              preview={preview}
              empty={!objects.length}
              toggleGrid={() => setGrid(!grid)}
              togglePreview={() => setPreview(!preview)}
              fit={(selected) => studio.current?.fit('fit', selected)}
            />
            <Inspector
              scene={scene}
              selection={selection}
              select={select}
              update={update}
              changeItem={changeItem}
              duplicate={() => add(item)}
              remove={remove}
              ground={(entry) =>
                changeItem(studio.current?.ground(index, entry) ?? entry)
              }
              fit={(view) => studio.current?.fit(view)}
              playhead={playhead}
              playing={playing}
              togglePlayback={() => setPlaying((value) => !value)}
              setPlayhead={setPlayhead}
              addKeyframe={addKeyframe}
              removeKeyframe={removeKeyframe}
            />
          </div>
        </div>
      </Dialog>
      <ConfirmDialog
        open={discard}
        onOpenChange={setDiscard}
        title={t('Discard changes?')}
        desc={t('Render to canvas to keep your 3D scene.')}
        confirmText={t('Discard')}
        destructive
        handleConfirm={props.onClose}
      />
    </>
  )
}
