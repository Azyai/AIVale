import {
  GripHorizontal,
  Box,
  ImagePlus,
  Image,
  Film,
  PenLine,
  Play,
  Trash2,
  RotateCw,
  Maximize,
  Link2,
  Unlink,
  LoaderCircle,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Node } from '@/components/ai-elements/node'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Textarea } from '@/components/ui/textarea'

import { material, type NodeContent, type Step } from './document'
import { inputKind, downstream, outputKind } from './graph'
import { CanvasImage } from './images'
import { StepLabel, StepModel, ImageFields, VideoFields } from './step-settings'
import type { Workflow } from './use-workflow'
import { VideoPlayer } from './video-player'

function InputMenu({ data, flow }: { data: NodeContent; flow: Workflow }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const items = open ? [...flow.byId.values()] : []
  const disabled = downstream(items, data.step.id)
  const sources = new Set(data.inputs.map((i) => i.source))
  const entries = items.filter((i) => !disabled.has(i.id))
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        disabled={flow.locked || flow.byId.size < 2}
        render={<Button size='sm' variant='ghost' />}
      >
        <Link2 />
        {t('Inputs')} · {data.inputs.length}
      </DropdownMenuTrigger>
      <DropdownMenuContent className='max-h-72 w-64 overflow-auto'>
        <DropdownMenuGroup>
          {!entries.length && (
            <DropdownMenuItem disabled>
              {t('Circular connections are not allowed.')}
            </DropdownMenuItem>
          )}
          {entries.map(({ id, content }, index) => {
            const connected = sources.has(id)
            let label
            if (content.kind === 'node') {
              label = content.step.prompt || content.step.model
            } else if (content.kind === 'note' || content.kind === 'text') {
              label = content.text
            } else if (content.kind === 'image' && content.scene) {
              label = t('3D white model')
            } else label = content.prompt || t('Uploaded image')
            return (
              <DropdownMenuItem
                key={id}
                onClick={() =>
                  connected
                    ? flow.link(id, data.step.id)
                    : flow.connect(id, data.step.id)
                }
              >
                {connected ? <Unlink /> : <Link2 />}
                <span className='sr-only'>
                  {connected ? t('Disconnect') : t('Connect')}
                </span>
                <StepLabel kind={outputKind(content)} />
                <span className='truncate'>
                  {index + 1} · {label}
                </span>
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function Generator({
  data,
  userId,
  flow,
}: {
  data: NodeContent
  userId: number
  flow: Workflow
}) {
  const { t } = useTranslation()
  const { step, inputs, result, stale } = data
  const { kind, id } = step
  const disabled = flow.locked
  const placeholder = {
    scene: t('Describe a pose or upload a reference image.'),
    text: t('Describe the copy you need…'),
    image: t('Describe the image you want to create…'),
    video: t('Describe the scene and motion…'),
  }[kind]
  const Icon = { image: Image, text: PenLine, video: Film, scene: Box }[kind]
  const change = (patch: Partial<Step>) => flow.update(id, patch)
  const kinds = inputs.map((input) => {
    const src = flow.byId.get(input.source)
    return src && inputKind(src.content, step, input.mode)
  })
  const images = kinds.filter(
    (k) => k === 'image' || k === 'first' || k === 'last'
  ).length
  const assets = inputs.flatMap((link) => {
    const src = flow.byId.get(link.source)
    const value = src && material(src.content)
    return value?.kind === 'image'
      ? [{ source: link.source, asset: value.asset }]
      : []
  })
  const status = flow.progress?.id === id ? flow.progress.status : undefined
  const active = status === 'running' || status === 'waiting'
  const videoUrl = step.requireVideo ? (flow.urls.get(id) ?? '') : ''
  let state
  if (status === 'waiting') state = t('Waiting for video')
  else if (active) state = t('Processing')
  else if (status === 'failed') state = t('Generation failed')
  else if (status === 'stopped') state = t('Stopped')
  else if (stale) state = t('Needs update')
  else if (result) state = t('Result')
  else state = t('Not run')
  return (
    <Node
      handles={{ source: true, target: true }}
      className='ic-generator'
      data-kind={kind}
      data-active={active}
    >
      <header>
        <span className='ic-node-kind'>
          <StepLabel kind={kind} />
        </span>
        <GripHorizontal className='ic-node-grip' />
        <span
          className='ic-step-status'
          data-stale={!!stale || status === 'failed'}
        >
          {state}
        </span>
        <Button
          className='nodrag'
          variant='destructive'
          disabled={disabled}
          size='icon-sm'
          aria-label={t('Delete')}
          onClick={() => flow.remove(id)}
        >
          <Trash2 />
        </Button>
      </header>
      <div className='ic-node-preview nodrag nopan nowheel'>
        {!result && (
          <div className='ic-node-empty'>
            {active ? (
              <LoaderCircle className='motion-safe:animate-spin' />
            ) : (
              <>
                <Icon />
                {kind === 'scene' && (
                  <span>
                    {t(
                      'AI sets up the scene. You can adjust the pose and camera.'
                    )}
                  </span>
                )}
              </>
            )}
          </div>
        )}
        {result?.kind === 'text' && <p>{result.text}</p>}
        {result?.kind === 'image' && (
          <CanvasImage
            key={result.asset}
            userId={userId}
            asset={result.asset}
            alt={result.prompt}
          />
        )}
        {result?.kind === 'video' && (
          <VideoPlayer
            clip={result}
            key={result.taskId ?? result.asset}
            userId={userId}
          />
        )}
        {result && (
          <Button
            disabled={disabled}
            onClick={() => flow.preview(id)}
            variant='secondary'
            size='icon-sm'
            aria-label={t('Preview')}
          >
            <Maximize />
          </Button>
        )}
      </div>
      <div className='ic-node-fields nodrag nopan nowheel'>
        {kind === 'scene' && (
          <div className='ic-scene-actions'>
            <Button
              size='sm'
              variant='outline'
              disabled={disabled}
              onClick={() => flow.upload(id)}
            >
              <ImagePlus />
              {t('Upload reference image')}
            </Button>
            <div className='ic-ref-list'>
              {assets.map(({ source, asset }) => (
                <Button
                  variant='ghost'
                  key={source}
                  size='icon-sm'
                  disabled={disabled}
                  aria-label={t('Remove reference image')}
                  onClick={() => flow.link(source, id)}
                >
                  <CanvasImage
                    userId={userId}
                    asset={asset}
                    alt={t('Reference image')}
                  />
                  <X />
                </Button>
              ))}
            </div>
            {result?.kind === 'image' && result.scene && (
              <Button
                size='sm'
                variant='secondary'
                disabled={disabled}
                onClick={() => flow.director(id)}
              >
                <Box />
                {t('Edit 3D scene')}
              </Button>
            )}
          </div>
        )}
        <Textarea
          value={step.prompt}
          aria-label={placeholder}
          disabled={disabled}
          rows={2}
          maxLength={4000}
          placeholder={
            kinds.includes('text') ? t('Use connected text') : placeholder
          }
          onChange={(event) => change({ prompt: event.target.value })}
        />
        <div className='ic-settings'>
          <StepModel
            options={flow.options}
            step={step}
            disabled={disabled}
            change={(model) => change({ model })}
          />
          {(kind === 'image' || kind === 'scene') && (
            <ImageFields step={step} disabled={disabled} change={change} />
          )}
        </div>
        {kind === 'video' && (
          <VideoFields
            step={step}
            disabled={disabled}
            hasImage={!!images}
            combined={images > 1 || kinds.includes('video')}
            videoUrl={videoUrl}
            setUrl={(value) => flow.url(id, value)}
            change={change}
          />
        )}
        <footer>
          {(step.requireVideo && !videoUrl) || step.requireImage ? (
            <Button
              variant='outline'
              size='sm'
              disabled={disabled}
              onClick={() =>
                change({ requireImage: false, requireVideo: !!videoUrl.trim() })
              }
            >
              <X />
              {t('Clear missing reference')}
            </Button>
          ) : (
            <div className='flex items-center gap-1'>
              <InputMenu flow={flow} data={data} />
              {kind !== 'scene' && (
                <Button
                  size='icon-sm'
                  variant='ghost'
                  title={t('Upload reference image')}
                  aria-label={t('Upload reference image')}
                  disabled={disabled}
                  onClick={() => flow.upload(id)}
                >
                  <ImagePlus />
                </Button>
              )}
            </div>
          )}
          <Button
            size='sm'
            className='ic-primary'
            disabled={disabled}
            onClick={() => flow.prepare(id)}
          >
            {result ? <RotateCw /> : <Play />}
            {result ? t('Run again') : t('Run node')}
          </Button>
        </footer>
      </div>
    </Node>
  )
}
