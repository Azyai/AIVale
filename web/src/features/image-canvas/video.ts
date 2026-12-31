import { isAxiosError } from 'axios'
import { t } from 'i18next'
import { z } from 'zod'

import { createServerError } from '@/lib/server-error-message'

import {
  canvasRelay,
  imageInputs,
  readBlob,
  readImage,
  type GenerationRequest,
} from './generation'

export type VideoRatio = '16:9' | '9:16' | '1:1' | '4:3' | '3:4'
export type VideoResolution = '480p' | '720p' | '1080p'
type VideoOptions = {
  ratios: VideoRatio[]
  resolutions: VideoResolution[]
  seconds: number[]
  image: boolean
  video: boolean
  imageRole: boolean
  maxImages: number
  maxVideos: number
}
type VideoRequest = GenerationRequest & {
  ratio: VideoRatio
  resolution: VideoResolution
  seconds: number
  videoUrl?: string
  videoTaskId?: string
  videoTaskIds?: string[]
  videoFiles?: File[]
  imageRole?: 'first_frame' | 'reference_image'
}
type TaskRequest = Pick<GenerationRequest, 'keyId' | 'signal'> & { id: string }

const seedance = /seedance/i
const magi = /magi-2/i
const wan = /wanx?\d\.\d-(?:video|t2v|i2v|kf2v)/i

// Offer common presets supported by the gateway's task plugins. The gateway
// validates the exact channel capabilities and determines the billable tier.
export function videoOptions(model: string): VideoOptions {
  const options: VideoOptions = {
    ratios: ['16:9', '9:16'],
    resolutions: ['720p', '1080p'],
    seconds: [5, 10],
    image: true,
    video: false,
    imageRole: false,
    maxImages: 1,
    maxVideos: 0,
  }
  if (seedance.test(model) || magi.test(model) || wan.test(model)) {
    options.ratios.push('1:1', '4:3', '3:4')
    options.image = !/-t2v/i.test(model)
  }
  if (seedance.test(model)) {
    const v2 = /seedance[-. ]?2/i.test(model)
    options.resolutions = /fast|mini/i.test(model)
      ? ['720p', '480p']
      : ['720p', '1080p', '480p']
    if (v2) options.seconds.push(15)
    options.video = v2
    options.imageRole = v2
    if (v2) {
      options.maxImages = 9
      options.maxVideos = 3
      if (/seedance[-. ]?2[-.]5/i.test(model)) {
        options.maxVideos = 10
        options.seconds.push(20, 30)
      }
    }
  } else if (magi.test(model)) {
    options.image = false
    options.video = true
    options.maxVideos = 5
    options.resolutions = ['1080p']
    options.seconds = [5, 10, 15, 20, 30]
  } else if (wan.test(model)) {
    if (/wan3\.0-video/i.test(model)) options.maxImages = 10
    if (/wan2\.7-i2v|wan2\.2-kf2v/i.test(model)) options.maxImages = 2
    if (/wanx?2\.[12]/i.test(model)) options.seconds = [5]
    if (/wan2\.[67]|wan3/i.test(model)) options.seconds.push(15)
    if (/wanx2\.1/i.test(model)) options.resolutions = ['720p']
    if (/wan2\.2.*plus/i.test(model)) options.resolutions = ['1080p', '480p']
  } else if (/sora/i.test(model)) {
    options.seconds = [4, 8, 12]
    options.resolutions = ['720p']
  } else if (/veo/i.test(model)) {
    options.seconds = [8, 4, 6]
  } else if (/jimeng/i.test(model)) {
    if (/l20/i.test(model)) options.seconds = [5]
    options.resolutions = /1080p/i.test(model) ? ['1080p'] : ['720p']
  } else if (/kling|hailuo/i.test(model)) {
    options.resolutions = ['720p']
    if (/hailuo/i.test(model)) options.seconds = [6, 10]
  }
  if (!options.image) options.maxImages = 0
  return options
}

export function isVideoReferenceUrl(value: string): boolean {
  if (!/^https:\/\/[^/]/i.test(value) || /[\\\s]/.test(value)) return false
  try {
    const parsed = new URL(value)
    return !parsed.username && !parsed.password
  } catch {
    return false
  }
}

async function videoBody(
  input: VideoRequest,
  images: File[],
  tasks: string[],
  videoFiles: File[]
) {
  const { model, prompt, seconds, resolution, ratio, videoUrl, signal } = input
  const base = { model, prompt, seconds }
  // Seedance accepts references in metadata.content. Top-level file fields
  // are rejected or discarded when translated to the native API.
  if (seedance.test(model) || magi.test(model)) {
    const content = []
    const useReferences = videoUrl || tasks.length || images.length > 1
    for (const image of images) {
      content.push({
        type: 'image_url',
        image_url: { url: await readImage(image, signal) },
        role: useReferences
          ? 'reference_image'
          : (input.imageRole ?? 'first_frame'),
      })
    }
    for (const id of tasks) {
      content.push({
        type: 'video_url',
        video_url: { task_id: id },
        role: 'reference_video',
      })
    }
    for (const file of videoFiles) {
      content.push({
        type: 'video_url',
        video_url: { url: await readBlob(file, signal) },
        role: 'reference_video',
      })
    }
    if (videoUrl) {
      content.push({
        type: 'video_url',
        video_url: { url: videoUrl },
        role: 'reference_video',
      })
    }
    return {
      ...base,
      metadata: { resolution, ratio, ...(content.length ? { content } : {}) },
    }
  }
  const [reference] = images
  if (wan.test(model)) {
    if (images.length > 1) {
      const urls = await Promise.all(
        images.map((image) => readImage(image, signal))
      )
      if (/wan3\.0-video/i.test(model)) {
        return {
          ...base,
          resolution,
          ratio,
          media: urls.map((url) => ({ type: 'reference_image', url })),
        }
      }
      return {
        ...base,
        resolution,
        ratio,
        first_frame_url: urls[0],
        last_frame_url: urls[1],
      }
    }
    const image = reference
      ? { input_reference: await readImage(reference, signal) }
      : {}
    return { ...base, resolution, ratio, ...image }
  }
  const height = Number.parseInt(resolution, 10)
  const width = Math.round((height * 16) / 9)
  const size = ratio === '9:16' ? `${height}x${width}` : `${width}x${height}`
  if (videoFiles.length && !reference) {
    const form = new FormData()
    for (const [name, value] of Object.entries({ ...base, size })) {
      form.set(name, String(value))
    }
    if (videoFiles.length === 1) {
      form.set('input_reference', videoFiles[0])
      return form
    }
  }
  if (!reference) return { ...base, size }
  const form = new FormData()
  for (const [name, value] of Object.entries({ ...base, size })) {
    form.set(name, String(value))
  }
  form.set('input_reference', reference)
  return form
}

const taskId = z.string().regex(/^task_[A-Za-z0-9]{32}$/)
const pendingSubmission = z.object({
  status: z.literal('pending_review'),
  code: z.literal('task_submission_pending_review'),
  review_id: taskId,
  retryable: z.literal(false),
})
const submittedTask = z.object({
  id: taskId,
  status: z.enum(['queued', 'in_progress', 'completed', 'failed']),
  progress: z.number().min(0).max(100).optional(),
  error: z
    .union([z.string(), z.object({ message: z.string() })])
    .nullish()
    .transform((error) => (typeof error === 'string' ? error : error?.message)),
})
// Review of an existing task has an id. A POST held before acceptance
// has only a review_id and must never become a playable canvas item.
const videoStatus = submittedTask.extend({
  status: submittedTask.shape.status.or(
    z.enum(['pending_review', 'settled', 'released'])
  ),
})
export type VideoStatus = z.infer<typeof videoStatus>

export function videoReviewMessage(task?: VideoStatus): string | undefined {
  if (!task) return
  const { id, status } = task
  switch (status) {
    case 'pending_review':
      return t('Video task under review. Do not resubmit. Reference {{id}}', {
        id,
      })
    case 'settled':
      return t(
        'Payment settled. Video delivery unconfirmed. Reference {{id}}',
        { id }
      )
    case 'released':
      return t(
        'Reserved quota released. Video delivery unconfirmed. Reference {{id}}',
        { id }
      )
    default:
      return undefined
  }
}

export async function submitVideo(
  input: VideoRequest
): Promise<z.infer<typeof submittedTask> | z.infer<typeof pendingSubmission>> {
  const { seconds, resolution, ratio } = input
  const model = input.model.trim()
  const prompt = input.prompt.trim()
  const videoUrl = input.videoUrl?.trim()
  const videoFiles = input.videoFiles ?? []
  const options = videoOptions(model)
  if (
    !model ||
    model.length > 512 ||
    !prompt ||
    prompt.length > 4000 ||
    !options.seconds.includes(seconds) ||
    !options.resolutions.includes(resolution) ||
    !options.ratios.includes(ratio)
  ) {
    throw new Error(t('Check your model, prompt and video settings.'))
  }
  const images = imageInputs(input, options.maxImages)
  if (
    images.length &&
    !options.imageRole &&
    input.imageRole === 'reference_image'
  ) {
    throw new Error(t('This model does not support reference images.'))
  }
  if (videoUrl && (!options.video || !isVideoReferenceUrl(videoUrl))) {
    throw new Error(
      t('Choose a compatible video model and enter an HTTPS video URL.')
    )
  }
  if (videoFiles.length && !options.video) {
    throw new Error(t('This model does not support reference videos.'))
  }
  const tasks =
    input.videoTaskId === undefined
      ? (input.videoTaskIds ?? [])
      : [input.videoTaskId]
  if (
    (input.videoTaskId !== undefined && input.videoTaskIds?.length) ||
    tasks.some((id) => !taskId.safeParse(id).success) ||
    new Set(tasks).size !== tasks.length ||
    tasks.length + videoFiles.length + Number(!!videoUrl) > options.maxVideos
  ) {
    throw new Error(t('Check the video references for this model.'))
  }
  const payload = await canvasRelay(input, {
    path: '/pg/videos',
    body: () =>
      videoBody(
        { ...input, model, prompt, videoUrl },
        images,
        tasks,
        videoFiles
      ),
  })
  const review = pendingSubmission.safeParse(payload)
  if (review.success) return review.data
  const task = submittedTask.safeParse(payload).data
  if (!task) {
    throw createServerError(payload, t('Invalid video task response.'))
  }
  return task
}

function taskPath(id: string): `/pg/videos/${string}` {
  if (!taskId.safeParse(id).success) {
    throw new Error(t('Invalid video task response.'))
  }
  return `/pg/videos/${id}`
}

export async function getVideoStatus(input: TaskRequest): Promise<VideoStatus> {
  const payload = await canvasRelay(input, { path: taskPath(input.id) })
  const task = videoStatus.safeParse(payload).data
  if (!task || task.id !== input.id) {
    throw createServerError(payload, t('Invalid video task response.'))
  }
  return task
}

export async function getVideoContent(input: TaskRequest): Promise<Blob> {
  const data = await canvasRelay(input, {
    path: `${taskPath(input.id)}/content`,
    content: true,
  }).catch(async (error: unknown) => {
    const blob = isAxiosError<unknown>(error) ? error.response?.data : undefined
    if (
      blob instanceof Blob &&
      blob.type.includes('json') &&
      blob.size < 128 * 1024
    ) {
      // With responseType=blob, Axios also returns JSON errors as binary data.
      const payload: unknown = await blob
        .text()
        .then(JSON.parse)
        .catch(() => null)
      if (payload) {
        throw createServerError(
          payload,
          t('The model returned no usable video.')
        )
      }
    }
    throw error
  })
  if (data instanceof Blob && data.size > 0) {
    if (data.type.startsWith('video/')) return data
    if (data.type === 'application/octet-stream' || !data.type) {
      return data.slice(0, data.size, 'video/mp4')
    }
  }
  throw createServerError(data, t('The model returned no usable video.'))
}
