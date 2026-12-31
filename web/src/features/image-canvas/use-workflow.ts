import { useSearch } from '@tanstack/react-router'
import { useReactFlow, type XYPosition } from '@xyflow/react'
import { nanoid } from 'nanoid'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import {
  currentBoard,
  edit,
  placeDrawing,
  type CanvasItem,
  type Editor,
  type Step,
  type InputLink,
  type DisplayedItem,
  displayedItem,
  material,
} from './document'
import {
  changeItem,
  arrangeWorkflow,
  attachReference,
  canLink,
  compilePlan,
  makeNode,
  nodeWidth,
  nodeGap,
  outputKind,
  editNode,
  setLink,
} from './graph'
import type { useImageJobs } from './use-image-jobs'
import { videoOptions } from './video'
import {
  newStep,
  planIssue,
  stepIssue,
  type Options,
  type Plan,
} from './workflow'

type Props = {
  items: CanvasItem[]
  initialWorkflow?: boolean
  setState: Dispatch<SetStateAction<Editor>>
  options: Options
  job: ReturnType<typeof useImageJobs>
  prompt: string
  upload: (id: string) => void
  director: (id: string) => void
  focus: (id: string, related?: string[]) => void
  open: (item: DisplayedItem) => void
}

export function useWorkflow({
  items,
  initialWorkflow,
  options,
  job,
  prompt,
  upload,
  director,
  setState,
  focus,
  open,
}: Props) {
  const legacyWorkflow = useSearch({
    strict: false,
    select: (search) =>
      'workflow' in search && search.workflow === true ? true : undefined,
  })
  const [enabled, toggle] = useState(
    () =>
      initialWorkflow ??
      (!!legacyWorkflow || items.some((i) => i.content.kind === 'node'))
  )
  const [urls, setUrls] = useState(() => new Map<string, string>())
  const [review, setReview] = useState<Plan>()
  const { t } = useTranslation()
  const flow = useReactFlow()
  const locked = job.busy || !!job.recovery || !!job.draft || !!review
  const pending = items.filter(
    (i) => i.content.kind === 'node' && (!i.content.result || i.content.stale)
  ).length
  const byId = new Map(items.map((item) => [item.id, item]))
  function change(next: (items: CanvasItem[]) => CanvasItem[]) {
    if (locked) return
    job.resetProgress()
    setState((state) => edit(state, next(currentBoard(state).items)))
  }
  function add(
    kind: Step['kind'] | 'template',
    point?: XYPosition,
    sourceId?: string,
    initialPrompt?: string
  ) {
    if (locked) return
    const src = sourceId ? byId.get(sourceId) : undefined
    // Quick generation uses the displayed reference, even when the source
    // node has newer instructions that would otherwise trigger another charge.
    const snapshot =
      initialPrompt !== undefined &&
      src?.content.kind === 'node' &&
      src.content.stale
        ? src.content.result
        : undefined
    const center = src
      ? {
          x: src.x + src.width + nodeGap + nodeWidth / 2,
          y: src.y + src.height / 2,
        }
      : flow.screenToFlowPosition(
          point ?? { x: window.innerWidth / 2, y: window.innerHeight * 0.44 }
        )
    const template = kind === 'template'
    const first = newStep(template ? 'text' : kind, options)
    if (initialPrompt !== undefined) first.prompt = initialPrompt
    else if (!src && !items.some((i) => i.content.kind === 'node')) {
      first.prompt = prompt
    }
    if (src && outputKind(src.content) === 'video' && kind === 'video') {
      first.model =
        options.videoModels.find((model) => videoOptions(model).video) ??
        first.model
    }
    const node = makeNode(
      first,
      0,
      0,
      src && !snapshot ? [{ source: src.id, mode: 'auto' }] : []
    )
    toggle(true)
    const placed = placeDrawing(node, center, items, first.id)
    if (template) {
      placed.x = items.reduce(
        (left, i) => Math.max(left, i.x + i.width + nodeGap),
        placed.x - nodeWidth - nodeGap
      )
    } else {
      const neighbor = items.find((i) => placed.x === i.x + i.width + 32)
      if (neighbor) placed.x += nodeGap - 32
    }
    const entries = [placed]
    if (template) {
      const image = newStep('image', options)
      const video = newStep('video', options)
      const spacing = nodeWidth + nodeGap
      entries.push(
        makeNode(image, placed.x + spacing, placed.y, [
          { source: first.id, mode: 'auto' },
        ]),
        makeNode(video, placed.x + 2 * spacing, placed.y, [
          { source: first.id, mode: 'auto' },
          { source: image.id, mode: 'auto' },
        ])
      )
    }
    if (snapshot?.kind === 'image') {
      const id = nanoid()
      const [w, h] = snapshot.scene?.ratio.split(':').map(Number) ?? [1, 1]
      const image = {
        id,
        x: 0,
        y: 0,
        width: (nodeWidth * w) / Math.max(w, h),
        height: (nodeWidth * h) / Math.max(w, h),
        content: snapshot,
      }
      change((current) =>
        attachReference([...current, placed], image, first.id)
      )
      focus(first.id, [id])
      return
    }
    change((current) => [...current, ...entries])
    if (template) {
      focus(
        first.id,
        entries.slice(1).map((item) => item.id)
      )
    } else if (!point && items.length) focus(first.id, src ? [src.id] : [])
    else focus(first.id)
  }
  function connect(source: string, target: string) {
    if (!canLink(items, source, target)) {
      toast.error(t('Check the workflow connections.'))
      return
    }
    change((current) => setLink(current, source, target, 'auto'))
  }
  function link(source: string, target: string, mode?: InputLink['mode']) {
    change((current) => setLink(current, source, target, mode))
  }
  function update(id: string, patch: Partial<Step>) {
    const previous = byId.get(id)?.content
    if (
      previous?.kind === 'node' &&
      patch.requireVideo === undefined &&
      Object.entries(patch).every(
        ([key, value]) => previous.step[key as keyof Step] === value
      )
    ) {
      return
    }
    change((current) =>
      editNode(current, id, (c) => ({ ...c, step: { ...c.step, ...patch } }))
    )
  }
  function url(id: string, value: string) {
    if (locked) return
    setUrls((previous) => new Map(previous).set(id, value))
    update(id, { requireVideo: !!value.trim() })
  }
  function prepare(id?: string) {
    if (locked) return
    try {
      const plan = compilePlan(items, options.keyId ?? 0, urls, id)
      const problem = planIssue(plan, options)
      if (problem) {
        const failed = plan.steps.find((step) => stepIssue(plan, options, step))
        if (failed) focus(failed.id, [])
        toast.error(problem)
        return
      }
      toggle(true)
      setReview(plan)
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t('Check the workflow connections.')
      )
    }
  }
  function run() {
    if (
      !review ||
      job.busy ||
      job.recovery ||
      job.draft ||
      planIssue(review, options)
    ) {
      return
    }
    setReview(undefined)
    job.start({ kind: 'generate', plan: review })
  }
  return {
    enabled,
    toggle,
    options,
    locked,
    pending,
    byId,
    add,
    upload,
    director,
    addScene: (asset?: string) => {
      const source =
        asset &&
        items.find((i) => {
          const result = material(i.content)
          return result?.kind === 'image' && result.asset === asset
        })
      if (asset && !source) {
        toast.error(t('Upload reference image'))
        return
      }
      add('scene', undefined, source ? source.id : undefined, prompt)
    },
    arrange: () => {
      if (locked) return
      try {
        const next = arrangeWorkflow(items)
        change(() => next)
        requestAnimationFrame(
          () => void flow.fitView({ padding: 0.25, maxZoom: 1 })
        )
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : t('Check the workflow connections.')
        )
      }
    },
    connect,
    link,
    update,
    url,
    urls,
    prepare,
    review,
    run,
    progress: job.progress,
    preview: (id: string) => {
      const item = byId.get(id)
      const result = item && displayedItem(item)
      if (result && !locked) open(result)
    },
    zoom: (id: string) =>
      void flow.fitView({
        nodes: [{ id }],
        maxZoom: 1.15,
        padding: { left: '22px', right: '22px', top: '175px', bottom: '158px' },
      }),
    remove: (id: string) => change((current) => changeItem(current, id)),
    close: () => setReview(undefined),
  }
}

export type Workflow = ReturnType<typeof useWorkflow>
