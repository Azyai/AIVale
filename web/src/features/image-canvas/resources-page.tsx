import { Download, Film, Image as ImageIcon, PenLine } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/stores/auth-store'

import { useCanvas } from './cloud'
import { material, type Result } from './document'
import { useDownload } from './image-files'
import { CanvasImage } from './images'
import { VideoPlayer } from './video-player'

type Resource = {
  id: string
  board: string
  content: Result
}

export function CanvasResourcesPage() {
  const { t } = useTranslation()
  const userId = useAuthStore((state) => state.auth.user?.id)
  const query = useCanvas(userId ?? 0)
  const download = useDownload(userId ?? 0)

  if (!userId || query.isPending) return <LoadingState className='min-h-dvh' />
  if (query.isError) {
    return (
      <ErrorState
        className='min-h-dvh'
        title={t('Could not load generated resources.')}
        onRetry={() => void query.refetch()}
      />
    )
  }
  if (!query.data) return <LoadingState className='min-h-dvh' />

  const resources: Resource[] = query.data.state.album.boards.flatMap((board) =>
    board.items.flatMap((item) => {
      const content = material(item.content)
      if (
        !content ||
        (content.kind !== 'image' &&
          content.kind !== 'video' &&
          content.kind !== 'text')
      ) {
        return []
      }
      return [{ id: item.id, board: board.name, content }]
    })
  )

  return (
    <section className='min-h-[calc(100svh-4rem)] px-5 py-8 sm:px-8 lg:px-12'>
      <header className='mb-8 flex flex-wrap items-end justify-between gap-4'>
        <div>
          <p className='text-muted-foreground text-sm font-medium'>
            {t('Infinite canvas')}
          </p>
          <h2 className='mt-1 text-3xl font-semibold tracking-tight'>
            {t('Generated resources')}
          </h2>
          <p className='text-muted-foreground mt-2 max-w-2xl leading-relaxed'>
            {t(
              'Review images, videos and copy generated from quick tools and canvas workflows.'
            )}
          </p>
        </div>
        <span className='text-muted-foreground text-sm'>
          {t('{{count}} resources', { count: resources.length })}
        </span>
      </header>
      {!resources.length ? (
        <EmptyState
          icon={ImageIcon}
          title={t('No generated resources yet')}
          description={t(
            'Start an image, video or copy generation and your results will appear here.'
          )}
        />
      ) : (
        <div className='grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'>
          {resources.map((resource) => (
            <ResourceCard
              key={resource.id}
              resource={resource}
              userId={userId}
              download={download}
            />
          ))}
        </div>
      )}
    </section>
  )
}

function ResourceCard(props: {
  resource: Resource
  userId: number
  download: (asset: string) => Promise<void>
}) {
  const { t } = useTranslation()
  const content = props.resource.content
  let media
  if (content.kind === 'image') {
    media = (
      <CanvasImage
        userId={props.userId}
        asset={content.asset}
        alt={content.prompt}
      />
    )
  } else if (content.kind === 'video') {
    media = <VideoPlayer clip={content} userId={props.userId} preview />
  } else {
    media = (
      <div className='flex h-full min-h-52 items-start gap-3 p-5'>
        <PenLine
          className='text-primary mt-1 size-5 shrink-0'
          aria-hidden='true'
        />
        <p className='leading-relaxed whitespace-pre-wrap'>{content.text}</p>
      </div>
    )
  }
  let typeLabel = 'Video'
  if (content.kind === 'image') typeLabel = 'Image'
  if (content.kind === 'text') typeLabel = 'Copywriting'
  return (
    <article className='border-primary/15 bg-background overflow-hidden rounded-2xl border shadow-sm'>
      <div className='bg-primary/5 flex aspect-[4/3] items-center justify-center overflow-hidden'>
        {media}
      </div>
      <div className='space-y-2 p-4'>
        <div className='flex items-center gap-2 text-sm font-medium'>
          {content.kind === 'image' && (
            <ImageIcon className='size-4' aria-hidden='true' />
          )}
          {content.kind === 'video' && (
            <Film className='size-4' aria-hidden='true' />
          )}
          {content.kind === 'text' && (
            <PenLine className='size-4' aria-hidden='true' />
          )}
          <span>{t(typeLabel)}</span>
        </div>
        <p className='text-muted-foreground line-clamp-3 text-sm leading-relaxed'>
          {content.kind === 'text'
            ? content.prompt
            : content.prompt || t('Generated result')}
        </p>
        {content.kind === 'image' && (
          <Button
            size='sm'
            variant='outline'
            onClick={() => void props.download(content.asset)}
          >
            <Download aria-hidden='true' />
            {t('Download')}
          </Button>
        )}
        {props.resource.board && (
          <p className='text-muted-foreground text-xs'>
            {t('Canvas')}: {props.resource.board}
          </p>
        )}
      </div>
    </article>
  )
}
