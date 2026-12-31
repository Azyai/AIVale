import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useBlocker } from '@tanstack/react-router'
import { useReactFlow, type XYPosition } from '@xyflow/react'
import { nanoid } from 'nanoid'
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { LoadingState } from '@/components/loading-state'

import { BoardMenu } from './board-menu'
import { imageQuery, storeAsset, storeImage, type useAutoSave } from './cloud'
import { Composer } from './composer'
import {
  changeGeometry,
  currentBoard,
  edit,
  fitOptions,
  placeDrawing,
  travel,
  displayedItem,
  type DisplayedItem,
  material,
  type Editor,
  type Drawing,
} from './document'
import {
  attachReference,
  changeItem,
  dragType,
  saveResult,
  updateScene,
} from './graph'
import { imageTypes } from './image-files'
import { CanvasImage } from './images'
import { ItemDialog } from './item-dialog'
import { Stage } from './stage'
import { Starter } from './starter'
import { SelectionTools, Tools, ZoomTools } from './tools'
import {
  useGenerationOptions,
  type GenerationKind,
} from './use-generation-options'
import { useImageJobs } from './use-image-jobs'
import { useWorkflow } from './use-workflow'
import { VideoPlayer } from './video-player'
import type { WhiteScene } from './whitebox/scene'
import { WorkflowStart } from './workflow-bar'

const WhiteboxEditor = lazy(() => import('./whitebox'))

export function Workspace(props: {
  userId: number
  state: Editor
  workflow?: boolean
  quickOnly?: boolean
  initialKind?: GenerationKind
  setState: Dispatch<SetStateAction<Editor>>
  save: ReturnType<typeof useAutoSave>
  reload: () => void
}) {
  const { t } = useTranslation()
  const flow = useReactFlow()
  const board = currentBoard(props.state)
  const [hand, setHand] = useState(false)
  const [selectedId, select] = useState<string>()
  const selected = board.items.find((item) => item.id === selectedId)
  const [dialog, open] = useState<DisplayedItem | null>()
  const visible = selected && displayedItem(selected)
  const client = useQueryClient()
  const [studio, direct] = useState<{
    id?: string
    scene?: WhiteScene
    reference?: string
    referenceAsset?: string
    recover?: boolean
  }>()
  const guide = useQuery({
    ...imageQuery(
      props.userId,
      studio?.referenceAsset ?? studio?.reference ?? ''
    ),
    enabled: !!(studio?.referenceAsset ?? studio?.reference),
    meta: { errorToast: false },
  })
  const [kind, setKind] = useState<GenerationKind>(props.initialKind ?? 'image')
  const options = useGenerationOptions(props.userId, kind)
  const [prompt, setPrompt] = useState('')
  const [reference, refer] = useState<string>()
  const input = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const uploadTo = useRef<string | undefined>(undefined)
  const dropPoint = useRef<XYPosition | null>(null)
  const reveal = useRef<string | null>(null)
  const [quickResults, setQuickResults] = useState<
    { id: string; drawing: Drawing }[]
  >([])

  function fitNodes(id: string, related: string[]) {
    requestAnimationFrame(() => {
      const mobile = window.innerWidth <= 760
      const ids = mobile ? [id] : [id, ...related]
      void flow.fitView({
        nodes: ids.map((id) => ({ id })),
        maxZoom: 1,
        padding: mobile
          ? { top: '175px', bottom: '158px', left: '20px', right: '20px' }
          : { top: '155px', bottom: '136px', left: '85px', right: '56px' },
      })
    })
  }
  function add(
    drawing: Drawing,
    asReference = false,
    nodeId?: string,
    target?: string
  ) {
    if (props.quickOnly) {
      const id = nanoid()
      setQuickResults((previous) =>
        [{ id, drawing }, ...previous.filter((entry) => entry.id !== id)].slice(
          0,
          12
        )
      )
      props.setState((previous) => {
        const items = currentBoard(previous).items
        return edit(previous, [
          ...items,
          placeDrawing(drawing, { x: 0, y: 0 }, items, id),
        ])
      })
      return
    }
    if (target) {
      const id = nanoid()
      props.setState((previous) =>
        edit(
          previous,
          attachReference(
            currentBoard(previous).items,
            { ...drawing, id, x: 0, y: 0 },
            target
          )
        )
      )
      select(target)
      fitNodes(target, [id])
      return
    }
    const content = drawing.content
    if (nodeId && content.kind !== 'node' && content.kind !== 'note') {
      props.setState((previous) =>
        edit(
          previous,
          saveResult(currentBoard(previous).items, nodeId, content)
        )
      )
      return
    }
    const center = flow.screenToFlowPosition(
      dropPoint.current ?? {
        x: window.innerWidth / 2,
        y: window.innerHeight * 0.42,
      }
    )
    const id = nanoid()
    reveal.current = id
    props.setState((previous) => {
      const items = currentBoard(previous).items
      return edit(previous, [
        ...items,
        placeDrawing(drawing, center, items, id),
      ])
    })
    setHand(false)
    select(id)
    if (asReference && drawing.content.kind === 'image') {
      setReference(drawing.content.asset)
    }
  }
  const job = useImageJobs(props.userId, add)
  const graph = useWorkflow({
    items: board.items,
    initialWorkflow: props.workflow,
    setState: props.setState,
    options,
    job,
    prompt,
    open,
    upload: (id) => upload(false, id),
    director: editScene,
    focus: (id, related) => {
      setHand(false)
      if (related) fitNodes(id, related)
      else reveal.current = id
      select(id)
    },
  })
  function director() {
    dropPoint.current = null
    direct({})
  }
  function editScene(id: string) {
    const entry = graph.byId.get(id)?.content
    if (!entry) return
    const value = material(entry)
    const draft = job.draft?.id === id ? job.draft : undefined
    const scene =
      draft?.scene ?? (value?.kind === 'image' ? value.scene : undefined)
    if (!scene) return
    const ref =
      entry.kind === 'node'
        ? entry.inputs.flatMap((link) => {
            const source = graph.byId.get(link.source)
            const content = source && material(source.content)
            return content?.kind === 'image' ? [content.asset] : []
          })[0]
        : undefined
    const linked = scene.referenceAsset ?? ref
    direct({
      id,
      scene,
      reference: linked,
      referenceAsset: linked,
      recover: !!draft,
    })
  }
  async function render(scene: WhiteScene, file: File) {
    const asset = await storeImage(
      client,
      props.userId,
      file,
      new AbortController().signal
    )
    const id = studio?.id
    const original = id ? graph.byId.get(id) : undefined
    const old = original && material(original.content)
    const source = studio?.recover ? job.draft : old
    const from = source && 'prompt' in source ? source : undefined
    const content = {
      kind: 'image',
      scene,
      asset,
      prompt: from?.prompt ?? '',
      model: from?.model ?? '',
      receipt: from?.receipt,
    } as const
    const [w, h] = scene.ratio.split(':').map(Number)
    if (id) {
      if (
        !studio?.recover &&
        old?.kind === 'image' &&
        old.asset === asset &&
        JSON.stringify(studio?.scene) === JSON.stringify(scene)
      ) {
        direct(undefined)
        return
      }
      props.setState((previous) =>
        edit(
          previous,
          updateScene(
            currentBoard(previous).items,
            id,
            content,
            studio?.recover
          )
        )
      )
      if (old?.kind === 'image' && old.asset === reference) refer(asset)
      if (studio?.recover) job.dismiss()
    } else {
      add({
        width: (360 * w) / Math.max(w, h),
        height: (360 * h) / Math.max(w, h),
        content,
      })
    }
    direct(undefined)
  }
  async function uploadReference(file: File) {
    const asset = await storeImage(
      client,
      props.userId,
      file,
      new AbortController().signal
    )
    direct((current) =>
      current
        ? { ...current, reference: asset, referenceAsset: asset }
        : current
    )
    return asset
  }
  async function renderAnimation(scene: WhiteScene, file: File) {
    const asset = await storeAsset(
      client,
      props.userId,
      file,
      new AbortController().signal
    )
    const [w, h] = scene.ratio.split(':').map(Number)
    add({
      width: Math.round((390 * w) / Math.max(w, h)),
      height: Math.round((390 * h) / Math.max(w, h)),
      content: {
        kind: 'video',
        asset,
        model: t('AI white model'),
        prompt: scene.name ?? t('White model animation'),
      },
    })
    direct(undefined)
  }
  useEffect(() => {
    if (!job.busy) dropPoint.current = null
  }, [job.busy])
  const needsGuard =
    props.save.dirty || job.busy || !!job.recovery || !!job.draft || !!studio
  const blocked = useBlocker({
    shouldBlockFn: () => needsGuard,
    enableBeforeUnload: needsGuard,
    withResolver: true,
  })

  useEffect(() => {
    function frameSelection() {
      if (!selected) {
        void flow.fitView(fitOptions)
        return
      }
      const w = window.innerWidth
      const top = w <= 760 ? 175 : 132
      const bottom =
        (input.current?.closest('.ic-prompt')?.getBoundingClientRect().top ??
          window.innerHeight - (graph.enabled ? 135 : 240)) - 12
      const available = Math.max(70, bottom - top)
      const zoom = Math.max(
        0.05,
        Math.min(
          flow.getZoom(),
          (w - 56) / selected.width,
          available / selected.height
        )
      )
      const at = flow.flowToScreenPosition({ x: selected.x, y: selected.y })
      if (
        at.x < (w <= 760 ? 20 : 80) ||
        at.x + selected.width * zoom > w - 20 ||
        at.y < top ||
        at.y + selected.height * zoom > bottom ||
        zoom !== flow.getZoom()
      ) {
        void flow.setViewport({
          x: w / 2 - (selected.x + selected.width / 2) * zoom,
          y: top + available / 2 - (selected.y + selected.height / 2) * zoom,
          zoom,
        })
      }
    }
    if (selected && reveal.current === selected.id) {
      reveal.current = null
      frameSelection()
    }
    // Reframe on width changes, without moving the canvas when a keyboard opens.
    let width = window.innerWidth
    let frame = 0
    function resize() {
      if (width === window.innerWidth) return
      width = window.innerWidth
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(frameSelection)
    }
    window.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('resize', resize)
      cancelAnimationFrame(frame)
    }
  }, [selected, flow, graph.enabled])

  function upload(asReference: boolean, target?: string) {
    const field = fileInput.current
    if (!field) return
    uploadTo.current = target
    field.multiple = !asReference && !target
    field.click()
  }
  function setReference(asset: string) {
    graph.toggle(false)
    refer(asset)
    input.current?.focus()
  }
  function fill(text: string) {
    graph.toggle(false)
    setPrompt(text)
    input.current?.focus()
  }
  function remove() {
    if (!selected) return
    if (
      visible?.content.kind === 'image' &&
      visible.content.asset === reference
    ) {
      refer(undefined)
    }
    props.setState(edit(props.state, changeItem(board.items, selected.id)))
    select(undefined)
  }
  function undo(direction: 'past' | 'future') {
    props.setState((previous) => travel(previous, direction))
    select(undefined)
    refer(undefined)
  }
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (
        graph.locked ||
        studio ||
        event.defaultPrevented ||
        event.isComposing ||
        document.querySelector(
          '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]'
        )
      ) {
        return
      }
      if (
        event.target instanceof HTMLElement &&
        (event.target.matches('input,textarea') ||
          event.target.isContentEditable)
      ) {
        return
      }
      if (event.metaKey || event.ctrlKey) {
        if (event.key.toLowerCase() === 'z') {
          event.preventDefault()
          undo(event.shiftKey ? 'future' : 'past')
        }
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        if (selected) {
          event.preventDefault()
          remove()
        }
      } else if (event.key === 'Escape') select(undefined)
    }
    function paste(event: ClipboardEvent) {
      const files = [...(event.clipboardData?.files ?? [])].filter((entry) =>
        entry.type.startsWith('image/')
      )
      if (
        !files.length ||
        dialog !== undefined ||
        graph.locked ||
        studio ||
        document.querySelector('[role="dialog"],[role="alertdialog"]')
      ) {
        return
      }
      event.preventDefault()
      dropPoint.current = null
      job.start({ kind: 'import', files, reference: false })
    }
    window.addEventListener('keydown', key)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('paste', paste)
    }
  })

  return (
    <main
      className='image-canvas'
      data-hand={hand}
      aria-label={t('Infinite canvas')}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault()
        if (graph.locked || studio) return
        const dragged = event.dataTransfer.getData(dragType)
        if (
          graph.enabled &&
          (dragged === 'image' ||
            dragged === 'video' ||
            dragged === 'scene' ||
            dragged === 'text')
        ) {
          graph.add(dragged, { x: event.clientX, y: event.clientY })
          return
        }
        const files = [...event.dataTransfer.files]
        if (!files.length || job.busy) return
        const id =
          event.target instanceof Element
            ? event.target.closest('.react-flow__node')?.getAttribute('data-id')
            : null
        if (
          id &&
          graph.enabled &&
          graph.byId.get(id)?.content.kind === 'node'
        ) {
          job.start({ kind: 'import', files, reference: false, target: id })
          return
        }
        dropPoint.current = { x: event.clientX, y: event.clientY }
        job.start({ kind: 'import', files, reference: false })
      }}
    >
      {!props.quickOnly && (
        <>
          <Stage
            board={board}
            flow={graph}
            userId={props.userId}
            hand={hand}
            selected={selectedId}
            select={(id) => {
              select(id)
              if (id && graph.byId.get(id)?.content.kind === 'node') {
                graph.toggle(true)
              }
            }}
            open={open}
            change={(changes) =>
              props.setState((previous) => changeGeometry(previous, changes))
            }
          />
          {!board.items.length &&
            !job.busy &&
            (graph.enabled ? (
              <WorkflowStart flow={graph} director={director} />
            ) : (
              <Starter upload={() => upload(false)} fill={fill} />
            ))}
          <BoardMenu
            userId={props.userId}
            state={props.state}
            onChange={props.setState}
            save={props.save}
            busy={graph.locked}
            reload={props.reload}
          />
          <Tools
            hand={hand}
            setHand={(value) => {
              setHand(value)
              select(undefined)
            }}
            busy={graph.locked}
            director={director}
            upload={() => upload(false)}
            note={() => {
              dropPoint.current = null
              open(null)
            }}
            undo={
              !graph.locked && props.state.past.length
                ? () => undo('past')
                : undefined
            }
            redo={
              !graph.locked && props.state.future.length
                ? () => undo('future')
                : undefined
            }
          />
          <ZoomTools />
          {selected && visible && !graph.locked && (
            <SelectionTools
              userId={props.userId}
              item={visible}
              connect={(kind) => graph.add(kind, undefined, selected.id)}
              open={() => open(visible)}
              director={() => editScene(visible.id)}
              reference={setReference}
              usePrompt={fill}
              remove={remove}
              duplicate={() => {
                dropPoint.current = null
                add({
                  content: visible.content,
                  width: selected.width,
                  height: selected.height,
                })
              }}
              order={(front) => {
                const rest = board.items.filter(
                  (item) => item.id !== selected.id
                )
                props.setState(
                  edit(
                    props.state,
                    front ? [...rest, selected] : [selected, ...rest]
                  )
                )
              }}
            />
          )}
        </>
      )}
      {props.quickOnly && (
        <section
          className='ic-quick-generation'
          aria-labelledby='quick-generation-title'
        >
          <div className='ic-quick-heading'>
            <h2 id='quick-generation-title'>{t('Quick generation')}</h2>
            <p>
              {t(
                'Generate an image, video or piece of copy directly. Move to the infinite canvas when you need connected references and a full workflow.'
              )}
            </p>
          </div>
          {quickResults.length > 0 && (
            <div className='ic-quick-results' aria-label={t('Recent results')}>
              {quickResults.map((entry) => {
                const content = entry.drawing.content
                return (
                  <article key={entry.id} className='ic-quick-result'>
                    <div className='ic-quick-result-media'>
                      {content.kind === 'image' && (
                        <CanvasImage
                          userId={props.userId}
                          asset={content.asset}
                          alt={content.prompt}
                        />
                      )}
                      {content.kind === 'video' && (
                        <VideoPlayer
                          clip={content}
                          userId={props.userId}
                          preview
                        />
                      )}
                      {content.kind === 'text' && <p>{content.text}</p>}
                    </div>
                    {(content.kind === 'image' || content.kind === 'video') && (
                      <p>{content.prompt || t('Generated result')}</p>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </section>
      )}
      <input
        ref={fileInput}
        hidden
        type='file'
        accept={imageTypes.join(',')}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]
          if (!files.length) return
          dropPoint.current = null
          job.start({
            kind: 'import',
            files,
            target: uploadTo.current,
            reference: !event.target.multiple && !uploadTo.current,
          })
          event.target.value = ''
        }}
      />
      <Composer
        flow={graph}
        options={options}
        kind={kind}
        setKind={setKind}
        input={input}
        prompt={prompt}
        change={setPrompt}
        reference={reference}
        removeReference={() => refer(undefined)}
        upload={() => upload(true)}
        userId={props.userId}
        job={job}
      />
      {dialog !== undefined && (
        <ItemDialog
          userId={props.userId}
          item={dialog}
          close={() => open(undefined)}
          save={(text) => {
            if (!dialog) {
              add({ content: { kind: 'note', text }, width: 240, height: 180 })
            } else {
              const value = dialog.content
              if (value.kind === 'text' || value.kind === 'note') {
                if (value.text === text) return
                const updated = { ...value, text }
                const original = graph.byId.get(dialog.id)?.content
                const content =
                  original?.kind === 'node' && updated.kind === 'text'
                    ? { ...original, result: updated }
                    : updated
                props.setState(
                  edit(props.state, changeItem(board.items, dialog.id, content))
                )
              }
            }
          }}
        />
      )}
      {studio && (
        <Suspense fallback={<LoadingState />}>
          <WhiteboxEditor
            initial={studio.scene}
            reference={guide.data}
            onReferenceUpload={uploadReference}
            onClose={() => direct(undefined)}
            onRender={render}
            onRenderAnimation={renderAnimation}
          />
        </Suspense>
      )}
      <ConfirmDialog
        open={blocked.status === 'blocked'}
        onOpenChange={(value) => {
          if (!value) blocked.reset?.()
        }}
        title={t('Leave canvas?')}
        desc={t(
          'Unsaved edits or pending results may be lost. A submitted generation can still be charged.'
        )}
        confirmText={t('Leave')}
        cancelBtnText={t('Stay')}
        handleConfirm={() => blocked.proceed?.()}
      />
    </main>
  )
}
