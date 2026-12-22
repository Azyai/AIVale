import { Box, KeyRound, Image, Film, PenLine } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { ModelSelector } from '@/components/model-group-selector'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
} from '@/components/ui/select'

import type { Step } from './document'
import { ratios as sceneRatios } from './whitebox/scene'
import {
  modelNames,
  resolveImage,
  sceneRatio,
  resolveVideo,
  type Options,
} from './workflow'

export function KeyPicker({
  options,
  disabled,
}: {
  options: Options
  disabled: boolean
}) {
  const { t } = useTranslation()
  const { keys, keyId } = options
  const selected = keys.find((entry) => entry.id === keyId)
  return (
    <Select
      value={keyId}
      disabled={disabled || !keys.length}
      onValueChange={(value) => {
        if (value) options.setKeyId(value)
      }}
    >
      <SelectTrigger
        size='sm'
        aria-label={t('Personal Key')}
        title={selected?.name}
        className='ic-key'
      >
        <KeyRound />
        <span className='hidden truncate sm:block'>
          {selected?.name ?? t('Personal Key')}
        </span>
      </SelectTrigger>
      <SelectContent side='top' className='min-w-52'>
        <SelectGroup>
          {keys.map((value) => (
            <SelectItem key={value.id} value={value.id}>
              {value.name}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

export function StepLabel({ kind }: { kind: Step['kind'] }) {
  const { t } = useTranslation()
  if (kind === 'scene') {
    return (
      <>
        <Box />
        {t('AI white model')}
      </>
    )
  }
  if (kind === 'image') {
    return (
      <>
        <Image />
        {t('Image')}
      </>
    )
  }
  if (kind === 'text') {
    return (
      <>
        <PenLine />
        {t('Copywriting')}
      </>
    )
  }
  return (
    <>
      <Film />
      {t('Video')}
    </>
  )
}

export function StepModel({
  step,
  options,
  change,
  disabled,
}: {
  step: Step
  options: Options
  change: (model: string) => void
  disabled: boolean
}) {
  const { t } = useTranslation()
  const category = {
    scene: t('3D white model'),
    video: t('Video'),
    image: t('Image'),
    text: t('Copywriting'),
  }[step.kind]
  const models = [
    ...modelNames(options, step.kind).map((value) => ({
      label: value,
      value,
      category,
    })),
    ...options.aliases.map((value) => ({
      label: value,
      value,
      category: t('Other'),
    })),
  ]
  return (
    <ModelSelector
      models={models}
      selectedModel={step.model}
      onModelChange={change}
      disabled={!models.length || options.loading || disabled}
      className='ic-model'
    />
  )
}

type FieldProps = {
  step: Step
  change: (value: Partial<Step>) => void
  disabled: boolean
}

function Choice<T extends string | number>({
  label,
  value,
  items,
  onChange,
  disabled,
  format = String,
}: {
  label: string
  value: T
  items: readonly T[]
  onChange: (value: T) => void
  disabled: boolean
  format?: (value: T) => string
}) {
  return (
    <Select
      value={value}
      disabled={disabled || items.length === 1}
      onValueChange={(next) => {
        if (next != null) onChange(next)
      }}
    >
      <SelectTrigger size='sm' aria-label={label} title={label}>
        {format(value)}
      </SelectTrigger>
      <SelectContent side='top'>
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item} value={item}>
              {format(item)}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

export function ImageFields({ step, change, disabled }: FieldProps) {
  const { t } = useTranslation()
  if (step.kind === 'scene') {
    return (
      <Choice
        label={t('Aspect ratio')}
        items={sceneRatios}
        value={sceneRatio(step)}
        disabled={disabled}
        onChange={(ratio) => change({ ratio })}
      />
    )
  }
  const { ratio, ratios } = resolveImage(step)
  return (
    <Choice
      label={t('Aspect ratio')}
      items={ratios}
      value={ratio}
      disabled={disabled}
      onChange={(ratio) => change({ ratio })}
    />
  )
}

export function VideoFields({
  step,
  change,
  disabled,
  hasImage,
  combined,
  videoUrl,
  setUrl,
}: FieldProps & {
  hasImage: boolean
  combined?: boolean
  videoUrl: string
  setUrl: (value: string) => void
}) {
  const { t } = useTranslation()
  const { ratio, seconds, resolution, config } = resolveVideo(step)
  return (
    <div className='ic-settings ic-video-fields'>
      <Choice
        label={t('Aspect ratio')}
        items={config.ratios}
        value={ratio}
        disabled={disabled}
        onChange={(ratio) => change({ ratio })}
      />
      <Choice
        label={t('Resolution')}
        items={config.resolutions}
        value={resolution}
        disabled={disabled}
        onChange={(resolution) => change({ resolution })}
      />
      <Choice
        label={t('Video duration')}
        items={config.seconds}
        value={seconds}
        disabled={disabled}
        format={(value) => value + t('s')}
        onChange={(seconds) => change({ seconds })}
      />
      {config.imageRole &&
        !combined &&
        step.useImage &&
        hasImage &&
        !videoUrl.trim() && (
          <Choice
            label={t('Reference image')}
            items={['first_frame', 'reference_image'] as const}
            value={step.imageRole ?? 'first_frame'}
            disabled={disabled}
            format={(value) =>
              value === 'first_frame' ? t('First frame') : t('Reference image')
            }
            onChange={(imageRole) => change({ imageRole })}
          />
        )}
      {(config.video || videoUrl || step.requireVideo) && (
        <Input
          className='h-8 min-w-32 flex-1 text-xs'
          type='url'
          autoComplete='off'
          maxLength={4096}
          value={videoUrl}
          onChange={(event) => setUrl(event.target.value)}
          disabled={disabled}
          aria-label={t('Reference video URL')}
          placeholder={
            step.requireVideo
              ? t('Reference video URL')
              : t('Reference video URL (optional)')
          }
        />
      )}
    </div>
  )
}
