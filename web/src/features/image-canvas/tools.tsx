import { useReactFlow, useViewport } from '@xyflow/react'
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Box,
  Network,
  Copy,
  Download,
  Hand,
  ImagePlus,
  Maximize,
  Minus,
  MousePointer2,
  Pencil,
  Plus,
  Redo2,
  Scan,
  StickyNote,
  Trash2,
  Undo2,
  WandSparkles,
} from 'lucide-react'
import type { ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import { fitOptions, type DisplayedItem, type Step } from './document'
import { useDownload } from './image-files'
import { StepLabel } from './step-settings'

function Tool(props: ComponentProps<typeof Button> & { label: string }) {
  const { label, ...button } = props
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant='ghost'
            size='icon-lg'
            aria-label={label}
            {...button}
          />
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export function Tools(props: {
  hand: boolean
  setHand: (hand: boolean) => void
  upload: () => void
  busy: boolean
  note: () => void
  director: () => void
  undo?: () => void
  redo?: () => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <div
        className='ic-panel ic-tools'
        role='group'
        aria-label={t('Canvas tools')}
      >
        <Tool
          label={t('Select')}
          aria-pressed={!props.hand}
          onClick={() => props.setHand(false)}
        >
          <MousePointer2 />
        </Tool>
        <Tool
          label={t('Pan canvas')}
          aria-pressed={props.hand}
          onClick={() => props.setHand(true)}
        >
          <Hand />
        </Tool>
        <span className='ic-divider' />
        <Tool
          label={t('Upload images')}
          disabled={props.busy}
          onClick={props.upload}
        >
          <ImagePlus />
        </Tool>
        <Tool
          label={t('3D director')}
          disabled={props.busy}
          onClick={props.director}
        >
          <Box />
        </Tool>
        <Tool disabled={props.busy} label={t('Add note')} onClick={props.note}>
          <StickyNote />
        </Tool>
      </div>
      <div className='ic-panel ic-history'>
        <Tool
          label={t('Undo change')}
          disabled={!props.undo}
          onClick={props.undo}
        >
          <Undo2 />
        </Tool>
        <Tool
          label={t('Redo change')}
          disabled={!props.redo}
          onClick={props.redo}
        >
          <Redo2 />
        </Tool>
      </div>
    </>
  )
}

export function ZoomTools() {
  const flow = useReactFlow()
  const zoom = useViewport().zoom
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  return (
    <div className='ic-panel ic-zoom'>
      <Tool
        label={t('Zoom out')}
        disabled={zoom <= 0.05}
        onClick={() => void flow.zoomOut()}
      >
        <Minus />
      </Tool>
      <Tool
        label={t('Actual size')}
        className='w-auto min-w-12 px-1 text-xs tabular-nums'
        onClick={() => void flow.zoomTo(1)}
      >
        {formatNumber(Math.round(zoom * 100), locale)}%
      </Tool>
      <Tool
        label={t('Zoom in')}
        disabled={zoom >= 6}
        onClick={() => void flow.zoomIn()}
      >
        <Plus />
      </Tool>
      <span className='ic-divider' />
      <Tool
        label={t('Fit to view')}
        onClick={() => void flow.fitView(fitOptions)}
      >
        <Scan />
      </Tool>
    </div>
  )
}

export function SelectionTools(props: {
  userId: number
  item: DisplayedItem
  open: () => void
  director: () => void
  reference: (asset: string) => void
  usePrompt: (text: string) => void
  connect: (kind: Step['kind']) => void
  duplicate: () => void
  remove: () => void
  order: (front: boolean) => void
}) {
  const { t } = useTranslation()
  const download = useDownload(props.userId)
  const content = props.item.content
  return (
    <div
      role='group'
      className='ic-panel ic-selection'
      aria-label={t('Selection')}
    >
      {content.kind === 'image' || content.kind === 'video' ? (
        <>
          {content.kind === 'image' && content.scene && (
            <Tool label={t('3D director')} onClick={props.director}>
              <Box />
            </Tool>
          )}
          {content.kind === 'image' && (
            <Button
              variant='ghost'
              className='ic-ink'
              aria-label={t('Use as reference')}
              title={t('Use as reference')}
              onClick={() => props.reference(content.asset)}
            >
              <WandSparkles />
              <span>{t('Use as reference')}</span>
            </Button>
          )}
          {content.prompt && (
            <Tool
              label={t('Reuse prompt')}
              onClick={() => props.usePrompt(content.prompt)}
            >
              <Pencil />
            </Tool>
          )}
          <Tool label={t('Preview')} onClick={props.open}>
            <Maximize />
          </Tool>
          {content.kind === 'image' && (
            <Tool
              label={t('Download')}
              onClick={() => void download(content.asset)}
            >
              <Download />
            </Tool>
          )}
        </>
      ) : (
        <>
          <Tool
            label={content.kind === 'note' ? t('Edit note') : t('Edit copy')}
            onClick={props.open}
          >
            <Pencil />
          </Tool>
          <Button
            variant='ghost'
            className='ic-ink'
            onClick={() => props.usePrompt(content.text)}
          >
            <WandSparkles />
            {t('Use as prompt')}
          </Button>
        </>
      )}
      <span className='ic-divider' />
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={t('Connect')}
          title={t('Connect')}
          render={<Button variant='ghost' size='icon-lg' />}
        >
          <Network />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuGroup>
            {(['text', 'image', 'video', 'scene'] as const).map((kind) => (
              <DropdownMenuItem key={kind} onClick={() => props.connect(kind)}>
                <StepLabel kind={kind} />
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Tool label={t('Bring to front')} onClick={() => props.order(true)}>
        <ArrowUpToLine />
      </Tool>
      <Tool label={t('Send to back')} onClick={() => props.order(false)}>
        <ArrowDownToLine />
      </Tool>
      <Tool label={t('Duplicate item')} onClick={props.duplicate}>
        <Copy />
      </Tool>
      <Tool label={t('Delete')} variant='destructive' onClick={props.remove}>
        <Trash2 />
      </Tool>
    </div>
  )
}
