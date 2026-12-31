import {
  useMutation,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { t } from 'i18next'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { handleServerError } from '@/lib/handle-server-error'
import { getServerErrorStatus } from '@/lib/server-error-message'

import { imageQuery, storeImage } from './cloud'
import { generateCopy } from './copywriting'
import type { Drawing, Receipt, Result, Step } from './document'
import { generateImages } from './generation'
import { asFile, validImage } from './image-files'
import { submitVideo, videoReviewMessage } from './video'
import { waitForVideo, extractVideoFrame } from './video-input'
import type { WhiteScene } from './whitebox/scene'
import {
  resolveImage,
  sceneRatio,
  resolveVideo,
  stepPrompt,
  stepInputs,
  type Plan,
} from './workflow'

type Job =
  | { kind: 'import'; files: File[]; reference: boolean; target?: string }
  | { kind: 'generate'; plan: Plan }
export type SceneDraft = {
  id: string
  scene: WhiteScene
  model: string
  prompt: string
  receipt: Receipt
}
export type Progress = {
  receipt?: Receipt
  id: string
  index: number
  total: number
  status: 'running' | 'waiting' | 'failed' | 'stopped' | 'done' | 'submitted'
}
type RunContext = {
  client: QueryClient
  userId: number
  onReady: (
    drawing: Drawing,
    asReference?: boolean,
    nodeId?: string,
    target?: string
  ) => void
  recover: (result: Blob | string) => void
  salvage?: (draft: SceneDraft) => void
  signal: AbortSignal
}

async function persistImage(
  ctx: RunContext,
  source: File | string,
  request?: { prompt: string; model: string; receipt: Receipt }
) {
  const { signal, client, userId } = ctx
  signal.throwIfAborted()
  let result: Blob | string = source
  try {
    if (typeof source === 'string') {
      // Provider downloads must never receive dashboard headers or cookies.
      const response = await fetch(source, {
        signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      })
      if (!response.ok) throw new Error(t('Could not load the image.'))
      result = await response.blob()
    }
    if (!(result instanceof Blob) || !validImage(result)) {
      throw new Error(t('Use a PNG, JPEG or WebP image up to 10 MB.'))
    }
    const bitmap = await createImageBitmap(result)
    const { width, height } = bitmap
    bitmap.close()
    if (width > 8192 || height > 8192 || width * height > 25_000_000) {
      throw new Error(
        t('Images must fit within 8192 pixels per side and 25 megapixels.')
      )
    }
    signal.throwIfAborted()
    const asset = await storeImage(client, userId, asFile(result), signal)
    signal.throwIfAborted()
    const scale = 360 / Math.max(width, height)
    return {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
      content: {
        kind: 'image',
        asset,
        receipt: request?.receipt,
        prompt: request?.prompt ?? '',
        model: request?.model ?? '',
      },
    } as const
  } catch (error) {
    if (request && !signal.aborted) ctx.recover(result)
    throw error
  }
}

function reportError(error: unknown) {
  if (getServerErrorStatus(error) === 413) {
    toast.error(t('Image storage is full. Remove unused images and try again.'))
  } else handleServerError(error, t('Generation failed'))
}

type Inputs = {
  references: File[]
  videoTaskIds: string[]
  videoFiles: File[]
  copy: string
}
function prepareInputs(ctx: RunContext, plan: Plan) {
  const { client, userId, signal } = ctx
  const finished = new Set<string>()
  const frames = new Map<string, File>()
  const outputs = new Map<string, Result>()
  const image = async (asset: string) =>
    asFile(await client.fetchQuery(imageQuery(userId, asset)))
  async function read(
    step: Step,
    waiting: () => void
  ): Promise<Inputs | { review: string }> {
    const references: File[] = []
    const videoTaskIds: string[] = []
    const videoFiles: File[] = []
    const text: string[] = []
    if (plan.reference && step.useImage) {
      references.push(await image(plan.reference))
    }
    for (const link of stepInputs(plan, step).links) {
      signal.throwIfAborted()
      const value = link.value ?? outputs.get(link.source)
      if (!value) throw new Error(t('Check the workflow connections.'))
      if (value.kind === 'text' || value.kind === 'note') {
        text.push(value.text.trim())
      }
      if (value.kind === 'image') references.push(await image(value.asset))
      if (value.kind !== 'video') continue
      if (value.asset) {
        videoFiles.push(asFile(await image(value.asset)))
        continue
      }
      if (!value.taskId || !value.keyId) {
        throw new Error(t('Check the workflow connections.'))
      }
      const task = { keyId: value.keyId, id: value.taskId, signal }
      const key = `${task.keyId}/${task.id}`
      if (!finished.has(key)) {
        waiting()
        const status = await waitForVideo(task)
        if (status.status !== 'completed') {
          return {
            review:
              videoReviewMessage(status) ??
              t('Video unavailable. Check the original Key or task logs.'),
          }
        }
        finished.add(key)
      }
      if (link.kind === 'video') {
        videoTaskIds.push(task.id)
      } else if (link.kind === 'first' || link.kind === 'last') {
        const frame = `${key}/${link.kind}`
        const file =
          frames.get(frame) ??
          (await extractVideoFrame({ ...task, frame: link.kind }))
        frames.set(frame, file)
        references.push(file)
      } else throw new Error(t('Check the workflow connections.'))
    }
    return {
      references,
      videoTaskIds,
      videoFiles,
      copy: text.join('\n\n'),
    }
  }
  return { outputs, read }
}

// Direct actions and workflows share the same paid calls. Save accepted tasks
// before waiting for dependencies, never replay a POST on failure or reload.
export async function runPlan(
  ctx: RunContext,
  plan: Plan,
  report: (progress: Progress) => void
) {
  const firstScene = plan.steps.findIndex((step) => step.kind === 'scene')
  if (firstScene < 0) return execute(ctx, plan, report)
  // Check rendering before spending on any dependency and share the context.
  const [stage, adapter] = await Promise.all([
    import('./whitebox/render'),
    import('./whitebox/generate-scene'),
  ])
  ctx.signal.throwIfAborted()
  const renderer = stage.createWhiteRenderer()
  try {
    await execute(ctx, plan, report, {
      ...renderer,
      generate: adapter.generateScene,
    })
  } finally {
    renderer.dispose()
  }
}
type SceneRunner = {
  generate: typeof import('./whitebox/generate-scene').generateScene
  render: (
    scene: WhiteScene,
    onPrepared?: (prepared: WhiteScene) => void
  ) => Promise<{ scene: WhiteScene; file: File }>
}
async function execute(
  ctx: RunContext,
  plan: Plan,
  report: (progress: Progress) => void,
  studio?: SceneRunner
) {
  const { signal } = ctx
  const { keyId, steps } = plan
  const { outputs, read } = prepareInputs(ctx, plan)
  for (const [index, step] of steps.entries()) {
    let receipt: Receipt
    const progress = (status: Progress['status']) =>
      report({
        id: step.id,
        index,
        total: steps.length,
        status,
        ...(status === 'failed' && step.kind === 'scene' && receipt
          ? { receipt }
          : {}),
      })
    function commit(drawing: Drawing & { content: Result }) {
      signal.throwIfAborted()
      const extra = outputs.has(step.id)
      if (!extra) outputs.set(step.id, drawing.content)
      ctx.onReady(drawing, false, plan.inputs && !extra ? step.id : undefined)
    }
    try {
      signal.throwIfAborted()
      progress('running')
      const inputs = await read(step, () => progress('waiting'))
      signal.throwIfAborted()
      if ('review' in inputs) {
        progress('stopped')
        toast.warning(inputs.review, { duration: Infinity, closeButton: true })
        return
      }
      const { references, copy, videoTaskIds, videoFiles } = inputs
      progress('running')
      const prompt = stepPrompt(step, copy)
      const model = step.model
      const startedAt = Date.now()
      const input = {
        keyId,
        model,
        prompt,
        signal,
        references,
        onRequestId: (requestId: string) => {
          receipt = { requestId, startedAt }
        },
      }
      if (step.kind === 'text') {
        const text = await generateCopy(input)
        commit({
          width: 310,
          height: 220,
          content: { kind: 'text', text, prompt, model, receipt },
        })
      } else if (step.kind === 'scene') {
        if (!studio) {
          throw new Error(t('Enable WebGL 2 to use the 3D director.'))
        }
        const draft = await studio.generate({
          ...input,
          ratio: sceneRatio(step),
        })
        signal.throwIfAborted()
        let scene = draft
        try {
          const fitted = await studio.render(draft, (prepared) => {
            scene = prepared
          })
          scene = fitted.scene
          const drawing = await persistImage(ctx, fitted.file)
          commit({
            ...drawing,
            content: { ...drawing.content, prompt, model, scene, receipt },
          })
        } catch (error) {
          if (!signal.aborted) {
            ctx.salvage?.({ id: step.id, scene, receipt, prompt, model })
          }
          throw error
        }
      } else if (step.kind === 'image') {
        const sources = await generateImages({
          ...input,
          ratio: resolveImage(step).ratio,
        })
        for (const source of sources) {
          commit(await persistImage(ctx, source, { prompt, model, receipt }))
        }
      } else {
        const { ratio, seconds, resolution, config } = resolveVideo(step)
        const task = await submitVideo({
          ...input,
          ratio,
          resolution,
          seconds,
          videoTaskIds,
          videoFiles,
          videoUrl: stepInputs(plan, step).videoUrl,
          imageRole:
            config.imageRole && references.length === 1
              ? step.imageRole
              : undefined,
        })
        if (task.status === 'pending_review') {
          progress('stopped')
          toast.warning(
            t(
              'Video submission pending review. Do not resubmit. Reference {{id}}',
              {
                id: task.review_id,
              }
            ),
            { duration: Infinity, closeButton: true }
          )
          return
        }
        const [w, h] = ratio.split(':').map(Number)
        const scale = 390 / Math.max(w, h)
        commit({
          width: Math.round(w * scale),
          height: Math.round(h * scale),
          content: {
            kind: 'video',
            taskId: task.id,
            keyId,
            model,
            prompt,
            receipt,
          },
        })
        if (task.status === 'failed') {
          throw new Error(task.error || t('Generation failed'))
        }
      }
      progress(step.kind === 'video' ? 'submitted' : 'done')
    } catch (error) {
      progress(signal.aborted ? 'stopped' : 'failed')
      throw error
    }
  }
}

export function useImageJobs(userId: number, onReady: RunContext['onReady']) {
  const client = useQueryClient()
  const pending = useRef<AbortController | null>(null)
  const [recovery, setRecovery] = useState<Blob | string>()
  const [progress, setProgress] = useState<Progress>()
  const [draft, setDraft] = useState<SceneDraft>()
  useEffect(() => () => pending.current?.abort(), [])
  const job = useMutation({
    retry: false,
    gcTime: 0,
    networkMode: 'always',
    meta: { errorToast: false },
    mutationFn: async ({ job, signal }: { job: Job; signal: AbortSignal }) => {
      const ctx = {
        client,
        userId,
        onReady,
        signal,
        recover: setRecovery,
        salvage: setDraft,
      }
      if (job.kind === 'generate') {
        await runPlan(ctx, job.plan, (step) => {
          if (job.plan.inputs) setProgress(step)
        })
        return
      }
      for (const file of job.files) {
        if (signal.aborted) return
        try {
          const drawing = await persistImage(ctx, file)
          ctx.onReady(drawing, job.reference, undefined, job.target)
        } catch (error) {
          if (!signal.aborted) reportError(error)
        }
      }
    },
    onError: (error, { signal }) => {
      if (!signal.aborted) reportError(error)
    },
    onSettled: () => {
      pending.current = null
    },
  })
  return {
    start: (next: Job) => {
      if (pending.current || recovery || draft) return
      setProgress(undefined)
      const controller = new AbortController()
      pending.current = controller
      job.mutate({ job: next, signal: controller.signal })
    },
    busy: job.isPending,
    generating: job.isPending && job.variables?.job.kind === 'generate',
    stop: () => pending.current?.abort(),
    progress,
    resetProgress: () => setProgress(undefined),
    recovery,
    draft,
    dismiss: () => {
      setRecovery(undefined)
      setDraft(undefined)
      setProgress(undefined)
    },
  }
}
