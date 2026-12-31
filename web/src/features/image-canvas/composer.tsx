import { Link } from '@tanstack/react-router'
import { ImagePlus, Network, Sparkles, Square, X } from 'lucide-react'
import { useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

import { Billing } from './billing'
import type { Step } from './document'
import { downloadImage } from './image-files'
import { CanvasImage } from './images'
import {
  ImageFields,
  KeyPicker,
  StepLabel,
  StepModel,
  VideoFields,
} from './step-settings'
import type { GenerationKind } from './use-generation-options'
import type { useImageJobs } from './use-image-jobs'
import type { Workflow } from './use-workflow'
import { type Options, planIssue, type Plan } from './workflow'
import { WorkflowBar } from './workflow-bar'

export function Composer(props: {
  userId: number
  input: RefObject<HTMLTextAreaElement | null>
  prompt: string
  change: (prompt: string) => void
  reference?: string
  removeReference: () => void
  upload: () => void
  job: ReturnType<typeof useImageJobs>
  flow: Workflow
  options: Options
  kind: GenerationKind
  setKind: (kind: GenerationKind) => void
}) {
  const { t } = useTranslation()
  const { job, kind, setKind, options, flow } = props
  const [image, setImage] = useState<Partial<Step>>({})
  const [video, setVideo] = useState<Partial<Step>>({})
  const [videoUrl, setUrl] = useState('')
  const { model, keyId, keys } = options
  const prompt = props.prompt.trim()
  const step: Step = {
    ...(kind === 'video' ? video : image),
    id: 'single',
    kind,
    model,
    prompt,
    useImage: true,
  }
  const plan: Plan = {
    keyId: keyId ?? 0,
    steps: [step],
    reference: props.reference,
    videoUrl: kind === 'video' ? videoUrl.trim() || undefined : undefined,
  }
  const issue = planIssue(plan, options)
  const disabled = job.busy || !!job.recovery || !!issue
  function generate() {
    if (!disabled) job.start({ kind: 'generate', plan })
  }
  let notice
  if (options.error) {
    notice = (
      <>
        {t('Unable to load models or Keys.')}
        <Button size='sm' onClick={options.retry}>
          {t('Retry')}
        </Button>
      </>
    )
  } else if (!options.loading && !keys.length) {
    notice = (
      <>
        {t('Choose an active personal Key.')}
        <Button size='sm' render={<Link to='/keys' />}>
          {t('API Keys')}
        </Button>
      </>
    )
  } else if (job.generating) {
    notice = t('Stopping the wait may still incur a charge.')
  } else if (job.busy) notice = t('Uploading...')
  else if (!options.loading && !model) {
    notice = t('Choose a model for this task.')
  } else if (!options.loading && (prompt || videoUrl) && issue) notice = issue
  else if (options.aliases.includes(model)) {
    notice = t('Check that this model supports the selected task.')
  }
  const recovery = job.recovery
  const placeholder = {
    text: t('Describe the copy you need…'),
    video: t('Describe the scene and motion…'),
    image: props.reference
      ? t('Describe how to change the reference image…')
      : t('Describe the image you want to create…'),
  }[kind]
  const label = {
    image: t('Image prompt'),
    video: t('Video prompt'),
    text: t('Copywriting prompt'),
  }[kind]
  return (
    <section className='ic-compose' aria-label={t('Generation')}>
      {recovery && (
        <div className='ic-panel ic-notice' role='alert'>
          {t(
            'Save the result before leaving. It could not be added to the canvas.'
          )}
          {typeof recovery === 'string' ? (
            <Button
              render={<a href={recovery} target='_blank' rel='noreferrer' />}
            >
              {t('Open image')}
            </Button>
          ) : (
            <Button onClick={() => downloadImage(recovery)}>
              {t('Download')}
            </Button>
          )}
          <Button
            variant='ghost'
            size='icon'
            aria-label={t('Dismiss')}
            onClick={job.dismiss}
          >
            <X />
          </Button>
        </div>
      )}
      {flow.enabled ? (
        <WorkflowBar flow={flow} job={job} />
      ) : (
        <>
          {notice && (
            <div className='ic-panel ic-notice' role='status'>
              {notice}
            </div>
          )}
          <div className='ic-panel ic-prompt'>
            <div className='ic-modes'>
              {(['image', 'video', 'text'] as const).map((value) => (
                <Button
                  key={value}
                  variant='ghost'
                  size='sm'
                  disabled={job.busy}
                  aria-pressed={kind === value}
                  className='ic-mode-button'
                  onClick={() => setKind(value)}
                >
                  <StepLabel kind={value} />
                </Button>
              ))}
              <Button
                variant='ghost'
                size='sm'
                className='ic-create-scene'
                disabled={flow.locked || options.loading}
                title={t('Add AI white model')}
                aria-label={t('Add AI white model')}
                onClick={() => flow.addScene(props.reference)}
              >
                <StepLabel kind='scene' />
              </Button>
              <Button
                render={<Link to='/canvas/workflow' />}
                variant='ghost'
                size='sm'
                className='ic-workflow-toggle'
                disabled={job.busy || !!job.recovery || options.loading}
                title={t('Workflow')}
                aria-label={t('Workflow')}
              >
                <Network />
                {t('Workflow')}
              </Button>
              <Billing options={options} plan={plan} />
            </div>
            <div className='ic-entry'>
              {props.reference && (
                <div className='ic-reference'>
                  <CanvasImage
                    key={props.reference}
                    userId={props.userId}
                    asset={props.reference}
                    alt={t('Reference image')}
                  />
                  <Button
                    className='ic-remove'
                    size='icon-xs'
                    aria-label={t('Remove reference image')}
                    onClick={props.removeReference}
                  >
                    <X />
                  </Button>
                </div>
              )}
              {!props.reference && (
                <Button
                  variant='ghost'
                  disabled={job.busy || !!job.recovery}
                  className='ic-add'
                  title={t('Upload reference image')}
                  aria-label={t('Upload reference image')}
                  onClick={props.upload}
                >
                  <ImagePlus className='size-5' />
                </Button>
              )}
              <Textarea
                ref={props.input}
                maxLength={4000}
                rows={2}
                value={props.prompt}
                onChange={(event) => props.change(event.target.value)}
                aria-label={label}
                placeholder={placeholder}
                onKeyDown={(event) => {
                  if (
                    event.key === 'Enter' &&
                    !event.nativeEvent.isComposing &&
                    (event.metaKey || event.ctrlKey)
                  ) {
                    event.preventDefault()
                    generate()
                  }
                }}
              />
            </div>

            {kind === 'video' && (
              <VideoFields
                step={step}
                disabled={job.busy}
                hasImage={!!props.reference}
                videoUrl={videoUrl}
                setUrl={setUrl}
                change={(next) => setVideo({ ...video, ...next })}
              />
            )}
            <div className='ic-settings'>
              <StepModel
                step={step}
                options={options}
                change={options.setModel}
                disabled={job.busy}
              />
              {kind === 'image' && (
                <ImageFields
                  step={step}
                  disabled={job.busy}
                  change={(next) => setImage({ ...image, ...next })}
                />
              )}
              <KeyPicker options={options} disabled={job.busy} />
              {job.generating ? (
                <Button className='ic-generate ic-stop' onClick={job.stop}>
                  <Square className='fill-current' />
                  {t('Stop waiting')}
                </Button>
              ) : (
                <Button
                  className='ic-generate'
                  disabled={disabled}
                  onClick={generate}
                  title={t('Generation uses your personal AIToken Key.')}
                >
                  <Sparkles />
                  {t('Generate')}
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  )
}
