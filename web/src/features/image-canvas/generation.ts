import { t } from 'i18next'
import { z } from 'zod'

import { api, getFreshAuthHeaders } from '@/lib/api'
import {
  createServerError,
  requireServerSuccess,
} from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import { validImage } from './image-files'

export const ratios = ['1:1', '3:2', '2:3', '16:9', '9:16'] as const
export type Ratio = (typeof ratios)[number]

const standardSizes: Record<Ratio, string> = {
  '1:1': '1024x1024',
  '3:2': '1536x1024',
  '2:3': '1024x1536',
  '16:9': '1536x864',
  '9:16': '864x1536',
}

// The 2K tier is shared by the Seedream 4.x and 5.x plugin profiles.
const seedreamSizes: Record<Ratio, string> = {
  '1:1': '2048x2048',
  '3:2': '2496x1664',
  '2:3': '1664x2496',
  '16:9': '2688x1512',
  '9:16': '1512x2688',
}

export function availableRatios(model: string): readonly Ratio[] {
  if (/dall-e-3$/i.test(model)) return ['1:1', '16:9', '9:16']
  if (/dall-e(-2)?$/i.test(model)) return ['1:1']
  if (/gpt-image/i.test(model)) return ['1:1', '3:2', '2:3']
  return ratios
}

export function supportsReference(model: string): boolean {
  return maxImageReferences(model) > 0
}

export function maxImageReferences(model: string): number {
  if (
    /dall-e-3$|qwen-image(?:-plus|-max)?(?:-\d{4}-\d{2}-\d{2})?$|z-image-turbo|wanx?\d\.\d-t2i/i.test(
      model
    )
  ) {
    return 0
  }
  if (/gpt-image/i.test(model)) return 16
  if (/seedream-5-0-(?:pro|flash)/i.test(model)) return 10
  if (/seedream/i.test(model)) return 14
  if (/qwen-image|wan2\.5-i2i/i.test(model)) return 3
  if (/wan2\.6-image/i.test(model)) return 4
  if (/wan2\.7-image/i.test(model)) return 9
  return 1
}

function imageSize(model: string, ratio: Ratio): string {
  if (/seedream/i.test(model)) return seedreamSizes[ratio]
  if (/dall-e-3$/i.test(model) && ratio !== '1:1') {
    return ratio === '16:9' ? '1792x1024' : '1024x1792'
  }
  return standardSizes[ratio]
}

export type GenerationRequest = {
  keyId: number
  model: string
  prompt: string
  signal: AbortSignal
  reference?: File
  references?: File[]
  onRequestId?: (id: string) => void
}

type ImageRequest = GenerationRequest & {
  ratio: Ratio
}

export function imageInputs(input: GenerationRequest, max: number): File[] {
  if (input.reference && input.references?.length) {
    throw new Error(t('Provide only one set of reference images.'))
  }
  const images = input.reference ? [input.reference] : (input.references ?? [])
  if (images.length && !max) {
    throw new Error(t('This model does not support reference images.'))
  }
  if (images.length > max) {
    throw new Error(t('Too many reference images for this model.'))
  }
  if (!images.every(validImage)) {
    throw new Error(t('Use a PNG, JPEG or WebP image up to 10 MB.'))
  }
  return images
}

export function readImage(file: File, signal: AbortSignal): Promise<string> {
  return readBlob(file, signal)
}

export function readBlob(file: Blob, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    const abort = () => reader.abort()
    signal.addEventListener('abort', abort, { once: true })
    reader.onloadend = () => {
      signal.removeEventListener('abort', abort)
      if (signal.aborted) reject(signal.reason)
      else if (typeof reader.result === 'string') resolve(reader.result)
      else reject(reader.error ?? new Error(t('Could not load the image.')))
    }
    reader.readAsDataURL(file)
  })
}

const imageEntry = z.object({
  b64_json: z.string().nullish(),
  url: z.string().nullish(),
})

function inlineImage(value: string): string | undefined {
  const payload = value.replace(/^data:image\/(?:jpeg|png|webp);base64,/i, '')
  if (!/^[a-z0-9+/]+={0,2}$/i.test(payload) || payload.length % 4 === 1) {
    return
  }
  let mime: string
  if (payload.startsWith('iVBORw0KGgo')) mime = 'image/png'
  else if (payload.startsWith('/9j/')) mime = 'image/jpeg'
  else if (payload.startsWith('UklGR') && payload.slice(12, 16) === 'RUJQ') {
    mime = 'image/webp'
  } else return
  return `data:${mime};base64,${payload}`
}

function imageSources(payload: unknown): string[] {
  const response = z
    .object({ data: z.unknown().optional(), error: z.unknown().optional() })
    .safeParse(payload)
  if (response.success && response.data.error) throw createServerError(payload)
  const data = response.data?.data
  const embedded: string[] = []
  const remote: string[] = []
  for (const raw of Array.isArray(data) ? data : [data]) {
    const item = imageEntry.safeParse(raw).data
    const url = item?.url?.trim() ?? ''
    const encoded =
      item?.b64_json?.trim() || (url.startsWith('data:') ? url : '')
    const source = encoded && inlineImage(encoded)
    if (source) embedded.push(source)
    if (!/^https:\/\//i.test(url)) continue
    try {
      const parsed = new URL(url)
      if (!parsed.username && !parsed.password) remote.push(parsed.href)
    } catch {
      // Ignore unusable URLs if a provider also supplied a valid payload.
    }
  }
  // A provider may split the same image across a URL and a Base64 entry.
  const results = embedded.length >= remote.length ? embedded : remote
  if (!results.length) throw new Error(t('The model returned no usable image.'))
  return results
}

export async function generateImages(input: ImageRequest): Promise<string[]> {
  const { keyId, ratio } = input
  const prompt = input.prompt.trim()
  const model = input.model.trim()
  if (
    !Number.isSafeInteger(keyId) ||
    keyId <= 0 ||
    !model ||
    model.length > 512 ||
    !prompt ||
    prompt.length > 4000 ||
    !availableRatios(model).includes(ratio)
  ) {
    throw new Error(t('Check your Key, model, prompt and aspect ratio.'))
  }
  const images = imageInputs(input, maxImageReferences(model))
  const request = {
    model,
    prompt,
    n: 1,
    size: imageSize(model, ratio),
    ...(/seedream|dall-e|qwen-image|z-image|wanx?\d\.\d-/i.test(model)
      ? { response_format: 'b64_json' }
      : {}),
  }
  let body: typeof request | FormData = request
  if (images.length) {
    body = new FormData()
    for (const [name, value] of Object.entries(request)) {
      body.set(name, String(value))
    }
    const field = images.length === 1 ? 'image' : 'image[]'
    for (const image of images) body.append(field, image)
  }

  const path = images.length ? '/pg/images/edits' : '/pg/images/generations'
  return imageSources(await canvasRelay(input, { path, body }))
}

type RelayBody = FormData | Record<string, unknown>
type RelayOperation =
  | {
      path:
        | '/pg/images/edits'
        | '/pg/images/generations'
        | '/pg/canvas/chat/completions'
        | '/pg/videos'
      body: RelayBody | (() => Promise<RelayBody>)
    }
  | { path: `/pg/videos/${string}`; content?: boolean }

// Refresh before dispatch. A charged operation must never be replayed by
// the HTTP client's 401 interceptor, even if its outcome is unknown.
export async function canvasRelay(
  {
    keyId,
    signal,
    onRequestId,
  }: Pick<GenerationRequest, 'keyId' | 'signal' | 'onRequestId'>,
  operation: RelayOperation
): Promise<unknown> {
  signal.throwIfAborted()
  if (!Number.isSafeInteger(keyId) || keyId <= 0) {
    throw new Error(t('Choose an active personal Key.'))
  }
  const session = useAuthStore.getState().auth.session?.sid
  if (!session) throw new Error(t('Session expired!'))
  let body: RelayBody | undefined
  if ('body' in operation) {
    body =
      typeof operation.body === 'function'
        ? await operation.body()
        : operation.body
  }
  signal.throwIfAborted()
  await getFreshAuthHeaders()
  signal.throwIfAborted()
  if (session !== useAuthStore.getState().auth.session?.sid) {
    throw new Error(t('Session expired!'))
  }
  const config = {
    signal,
    headers: { 'X-AIToken-Id': String(keyId) },
    skipAuthRefresh: true,
    skipErrorHandler: true,
  }
  const response =
    'body' in operation
      ? await api.post<unknown>(operation.path, body, config)
      : await api.get<unknown>(operation.path, {
          ...config,
          disableDuplicate: true,
          responseType: operation.content ? 'blob' : 'json',
        })
  signal.throwIfAborted()
  if (session !== useAuthStore.getState().auth.session?.sid) {
    throw new Error(t('Session expired!'))
  }
  const id = response.headers?.['x-oneapi-request-id']
  if (
    'body' in operation &&
    typeof id === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(id)
  ) {
    onRequestId?.(id)
  }
  return requireServerSuccess(response.data)
}
