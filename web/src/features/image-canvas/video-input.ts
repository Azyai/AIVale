import { t } from 'i18next'

import { useAuthStore } from '@/stores/auth-store'

import { asFile, validImage } from './image-files'
import { getVideoContent, getVideoStatus, type VideoStatus } from './video'

type VideoInput = Parameters<typeof getVideoStatus>[0]

function nextPoll(signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, 5000)
    function abort() {
      window.clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

// Only poll an already submitted task. Stopping this wait never submits or
// cancels a provider job, and must prevent the workflow charging another step.
export async function waitForVideo(
  input: VideoInput & {
    onProgress?: (status: VideoStatus) => void
  }
): Promise<VideoStatus> {
  const session = useAuthStore.getState().auth.session?.sid
  const timeout = new AbortController()
  const timer = window.setTimeout(() => timeout.abort(), 30 * 60 * 1000)
  const signal = AbortSignal.any([input.signal, timeout.signal])
  try {
    for (;;) {
      signal.throwIfAborted()
      if (useAuthStore.getState().auth.session?.sid !== session) {
        throw new Error(t('Session expired!'))
      }
      const status = await getVideoStatus({
        id: input.id,
        keyId: input.keyId,
        signal,
      })
      input.onProgress?.(status)
      signal.throwIfAborted()
      if (status.status === 'failed') {
        throw new Error(status.error || t('Generation failed'))
      }
      if (status.status !== 'queued' && status.status !== 'in_progress') {
        return status
      }
      await nextPoll(signal)
    }
  } catch (error) {
    input.signal.throwIfAborted()
    if (timeout.signal.aborted) {
      throw new Error(
        t('Video is still processing. Check the canvas for progress.')
      )
    }
    throw error
  } finally {
    window.clearTimeout(timer)
  }
}

// Decode a still locally only when requested. Whole-video references go
// through submitVideo with opaque task IDs and never download video bytes.
export async function extractVideoFrame(
  input: VideoInput & {
    frame: 'first' | 'last'
  }
): Promise<File> {
  const { signal, frame } = input
  const session = useAuthStore.getState().auth.session?.sid
  const blob = await getVideoContent(input)
  signal.throwIfAborted()
  const video = document.createElement('video')
  const canvas = document.createElement('canvas')
  const url = URL.createObjectURL(blob)
  const failure = new Error(t('Could not extract a frame from this video.'))
  const timeout = new AbortController()
  const timer = window.setTimeout(() => timeout.abort(failure), 30_000)
  const playback = AbortSignal.any([signal, timeout.signal])
  try {
    const image = await new Promise<Blob>((resolve, reject) => {
      playback.addEventListener('abort', () => reject(playback.reason), {
        once: true,
      })
      const capture = () => {
        try {
          const { videoWidth: width, videoHeight: height } = video
          if (
            !width ||
            !height ||
            width > 8192 ||
            height > 8192 ||
            width * height > 25_000_000
          ) {
            throw failure
          }
          canvas.width = width
          canvas.height = height
          const context = canvas.getContext('2d')
          if (!context) throw failure
          context.drawImage(video, 0, 0)
          canvas.toBlob(
            (result) => {
              if (result && validImage(result)) resolve(result)
              else reject(failure)
            },
            'image/jpeg',
            0.94
          )
        } catch (error) {
          reject(error)
        }
      }
      const once = { once: true, signal: playback }
      video.addEventListener('error', () => reject(failure), once)
      video.addEventListener(
        'loadeddata',
        () => {
          if (frame === 'first') return capture()
          if (!Number.isFinite(video.duration) || video.duration <= 0) {
            reject(failure)
            return
          }
          // Seek just inside the end timestamp, not the empty position after it.
          video.addEventListener('seeked', capture, once)
          try {
            video.currentTime = Math.max(0, video.duration - 0.001)
          } catch {
            reject(failure)
          }
        },
        once
      )
      video.muted = true
      video.playsInline = true
      video.preload = 'auto'
      video.src = url
    })
    signal.throwIfAborted()
    if (useAuthStore.getState().auth.session?.sid !== session) {
      throw new Error(t('Session expired!'))
    }
    return asFile(image)
  } finally {
    window.clearTimeout(timer)
    timeout.abort()
    URL.revokeObjectURL(url)
    video.removeAttribute('src')
    video.load()
    canvas.width = 0
    canvas.height = 0
  }
}
