import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CirclePlay, Film, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/stores/auth-store'

import { imageQuery } from './cloud'
import type { VideoClip } from './document'
import { downloadImage } from './image-files'
import { getVideoContent, getVideoStatus, videoReviewMessage } from './video'

export function VideoPlayer({
  clip,
  userId,
  preview = false,
}: {
  clip: VideoClip
  userId: number
  preview?: boolean
}) {
  const { t } = useTranslation()
  const { keyId, taskId: id } = clip
  const asset = clip.asset
  const sid = useAuthStore((s) => s.auth.session?.sid)
  const client = useQueryClient()
  const [requested, setRequested] = useState(preview)
  const taskKey = keyId && id ? { keyId, id } : undefined
  const scope = ['canvas-video', sid, keyId ?? 'asset', id ?? asset]
  const task = useQuery({
    queryKey: [...scope, 'status'],
    enabled: !!sid && !asset && !!taskKey,
    queryFn: ({ signal }) => {
      if (!taskKey) throw new Error('Video task is missing its identifier')
      return getVideoStatus({ ...taskKey, signal })
    },
    retry: false,
    refetchInterval: (query) => {
      const value = query.state.data?.status
      return !query.state.error &&
        (value === 'queued' || value === 'in_progress')
        ? 5000
        : false
    },
    staleTime: Infinity,
    gcTime: 60_000,
    meta: { errorToast: false },
  })
  const status = asset ? 'completed' : task.data?.status
  const review = videoReviewMessage(task.data)
  // A canvas can hold many large videos. Fetch bytes only on explicit preview.
  const media = useQuery({
    queryKey: [...scope, 'media'],
    enabled:
      !!sid && requested && status === 'completed' && (!!asset || !!taskKey),
    queryFn: ({ signal }) => {
      if (asset) return client.fetchQuery(imageQuery(userId, asset))
      if (taskKey) return getVideoContent({ ...taskKey, signal })
      return Promise.reject(new Error('Video task is missing its identifier'))
    },
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    meta: { errorToast: false },
  })
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!media.data) return
    const source = URL.createObjectURL(media.data)
    setUrl(source)
    return () => URL.revokeObjectURL(source)
  }, [media.data])

  let view
  if ((!asset && task.isError) || media.isError) {
    view = (
      <>
        <span>
          {t('Video unavailable. Check the original Key or task logs.')}
        </span>
        <Button
          variant='ghost'
          size='sm'
          onClick={() =>
            void (!asset && task.isError ? task.refetch() : media.refetch())
          }
        >
          <RefreshCw />
          {t('Retry')}
        </Button>
      </>
    )
  } else if (!asset && review) {
    view = (
      <>
        <span role='status' className='max-w-full px-2 wrap-anywhere'>
          {review}
        </span>
        {status === 'pending_review' && (
          <Button
            variant='ghost'
            size='sm'
            disabled={task.isFetching}
            onClick={() => void task.refetch()}
          >
            <RefreshCw aria-hidden='true' />
            {t('Refresh')}
          </Button>
        )}
      </>
    )
  } else if (!asset && status === 'failed') {
    view = (
      <span className='line-clamp-3'>
        {task.data?.error || t('Generation failed')}
      </span>
    )
  } else if (!asset && status !== 'completed') {
    view = (
      <>
        <Film className='size-6' />
        <span>
          {status === 'queued' ? t('Queued') : t('Processing')}{' '}
          {task.data?.progress !== undefined ? `${task.data.progress}%` : ''}
        </span>
      </>
    )
  } else if (!requested) {
    view = (
      <Button size='lg' variant='ghost' onClick={() => setRequested(true)}>
        <CirclePlay className='size-6' />
        {t('Play video')}
      </Button>
    )
  } else if (!url || !media.data) {
    view = <LoadingState inline size='sm' />
  } else {
    view = (
      <video
        aria-label={clip.prompt}
        controls
        playsInline
        preload='metadata'
        className='h-full max-h-[58dvh] w-full object-contain'
        src={url}
      />
    )
  }
  return (
    <>
      <div className={preview ? 'ic-video min-h-48' : 'ic-video h-full'}>
        <div
          className='nodrag nopan contents'
          onDoubleClick={(event) => event.stopPropagation()}
        >
          {view}
        </div>
      </div>
      {preview && (
        <div className='mt-3 flex flex-wrap items-center gap-3'>
          <code className='text-muted-foreground min-w-0 flex-1 text-xs break-all'>
            {id ?? asset}
          </code>
          <Button
            disabled={!media.data}
            onClick={() => {
              if (media.data) downloadImage(media.data)
            }}
          >
            {t('Download')}
          </Button>
        </div>
      )}
    </>
  )
}
