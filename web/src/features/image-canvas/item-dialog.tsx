import { Link } from '@tanstack/react-router'
import { ArrowUpRight } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

import type { DisplayedItem } from './document'
import { useDownload } from './image-files'
import { CanvasImage } from './images'
import { VideoPlayer } from './video-player'

export function ItemDialog(props: {
  userId: number
  item: DisplayedItem | null
  close: () => void
  save: (text: string) => void
}) {
  const { t } = useTranslation()
  const content = props.item?.content
  const [text, setText] = useState(
    content?.kind === 'note' || content?.kind === 'text' ? content.text : ''
  )
  const download = useDownload(props.userId)
  const receipt = content?.kind !== 'note' ? content?.receipt : undefined
  const startTime = receipt
    ? Math.max(1, receipt.startedAt - 3600000)
    : undefined
  const logs = receipt && (
    <Link
      className='text-primary inline-flex items-center gap-1 text-sm hover:underline'
      to='/usage-logs/$section'
      params={{ section: 'common' }}
      search={{ requestId: receipt.requestId, startTime }}
      target='_blank'
      rel='noopener'
    >
      {t('Usage Logs')}
      <ArrowUpRight size={14} />
    </Link>
  )
  if (content?.kind === 'video') {
    return (
      <Dialog
        open
        title={content.model}
        contentClassName='sm:max-w-4xl'
        onOpenChange={(value) => {
          if (!value) props.close()
        }}
      >
        <VideoPlayer clip={content} userId={props.userId} preview />
        <div className='mt-2 flex gap-4'>
          {logs}
          {content.taskId && (
            <Link
              className='text-primary inline-flex items-center gap-1 text-sm hover:underline'
              to='/usage-logs/$section'
              params={{ section: 'task' }}
              search={{ filter: content.taskId, startTime }}
              target='_blank'
              rel='noopener'
            >
              {t('Task Logs')}
              <ArrowUpRight size={14} />
            </Link>
          )}
        </div>
        <p className='mt-3 text-sm wrap-anywhere whitespace-pre-wrap'>
          {content.prompt}
        </p>
      </Dialog>
    )
  }
  if (content?.kind === 'image') {
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) props.close()
        }}
        title={content.model || t('Uploaded image')}
        contentClassName='sm:max-w-4xl'
        footer={
          <Button onClick={() => void download(content.asset)}>
            {t('Download')}
          </Button>
        }
      >
        <CanvasImage
          asset={content.asset}
          userId={props.userId}
          alt={content.prompt || t('Uploaded image')}
          className='mx-auto max-h-[58dvh] object-contain'
        />
        {logs}
        {content.prompt && (
          <p className='mt-3 text-sm wrap-anywhere whitespace-pre-wrap'>
            {content.prompt}
          </p>
        )}
      </Dialog>
    )
  }
  let title = props.item ? t('Edit note') : t('Add note')
  if (content?.kind === 'text') title = t('Edit copy')
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.close()
      }}
      title={title}
      contentClassName='sm:max-w-md'
      footer={
        <Button
          disabled={!text.trim()}
          onClick={() => {
            props.save(text.trim())
            props.close()
          }}
        >
          {t('Save')}
        </Button>
      }
    >
      {content?.kind === 'text' && (
        <p className='text-muted-foreground mb-2 flex items-center justify-between gap-2 text-xs'>
          {content.model}
          {logs}
        </p>
      )}
      <Textarea
        aria-label={title}
        value={text}
        rows={5}
        maxLength={content?.kind === 'text' ? 8000 : 500}
        onChange={(event) => setText(event.target.value)}
      />
    </Dialog>
  )
}
