import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  Box,
  GripVertical,
  LayoutGrid,
  LoaderCircle,
  Network,
  Play,
  Square,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

import { Billing } from './billing'
import { dragType } from './graph'
import { KeyPicker, StepLabel } from './step-settings'
import type { useImageJobs } from './use-image-jobs'
import type { Workflow } from './use-workflow'
import { planIssue } from './workflow'

export function WorkflowStart({
  flow,
  director,
}: {
  flow: Workflow
  director: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className='ic-graph-start'>
      <div className='ic-example' aria-hidden>
        {(['text', 'image', 'video'] as const).map((kind) => (
          <div key={kind}>
            <span data-kind={kind}>
              <StepLabel kind={kind} />
            </span>
            {kind !== 'video' && <ArrowRight />}
          </div>
        ))}
      </div>
      <h2>{t('Workflow')}</h2>
      <p>
        {t(
          'Drag nodes onto the canvas. Connect an output on the right to an input on the left.'
        )}
      </p>
      <div className='flex flex-wrap justify-center gap-2'>
        <Button
          className='ic-primary'
          disabled={flow.locked || flow.options.loading}
          onClick={() => flow.add('template')}
        >
          <Network />
          {t('Add sample workflow')}
        </Button>
        <Button
          variant='outline'
          disabled={flow.locked || flow.options.loading}
          onClick={() => flow.add('scene')}
        >
          <Box />
          {t('3D white model')}
        </Button>
        <Button variant='outline' disabled={flow.locked} onClick={director}>
          <Box />
          {t('3D director')}
        </Button>
      </div>
    </div>
  )
}

export function WorkflowBar({
  flow,
  job,
}: {
  flow: Workflow
  job: ReturnType<typeof useImageJobs>
}) {
  const { t } = useTranslation()
  const { options, progress, review } = flow
  const draft = job.draft
  let notice
  if (job.generating && progress) {
    notice = (
      <>
        <LoaderCircle className='size-4 shrink-0 motion-safe:animate-spin' />
        {progress.index + 1} / {progress.total} ·{' '}
        {progress.status === 'waiting'
          ? t('Waiting for video')
          : t('Processing')}
        <span>{t('Stopping the wait may still incur a charge.')}</span>
      </>
    )
  } else if (progress?.status === 'failed' || progress?.status === 'stopped') {
    notice = (
      <>
        {progress.receipt
          ? t(
              'The model responded, but the scene could not be saved. Check usage before running again.'
            )
          : t('Execution stopped. Completed nodes are kept.')}
        {progress.receipt && (
          <Button
            render={
              <Link
                to='/usage-logs/$section'
                params={{ section: 'common' }}
                search={{
                  requestId: progress.receipt.requestId,
                  startTime: Math.max(1, progress.receipt.startedAt - 3600000),
                }}
                target='_blank'
                rel='noopener'
              />
            }
            size='sm'
            variant='outline'
          >
            {t('Usage Logs')}
          </Button>
        )}
        {draft && (
          <>
            <Button size='sm' onClick={() => flow.director(draft.id)}>
              {t('Edit 3D scene')}
            </Button>
            <Button size='sm' variant='ghost' onClick={job.dismiss}>
              {t('Dismiss')}
            </Button>
          </>
        )}
      </>
    )
  } else if (options.error) {
    notice = (
      <>
        {t('Unable to load models or Keys.')}{' '}
        <Button size='sm' onClick={options.retry}>
          {t('Retry')}
        </Button>
      </>
    )
  } else if (!options.loading && !options.keys.length) {
    notice = (
      <>
        {t('Choose an active personal Key.')}{' '}
        <Button size='sm' render={<Link to='/keys' />}>
          {t('API Keys')}
        </Button>
      </>
    )
  }
  return (
    <>
      {notice && (
        <div role='status' className='ic-panel ic-notice'>
          {notice}
        </div>
      )}
      <section className='ic-panel ic-workflow-bar' aria-label={t('Workflow')}>
        <Button
          render={<Link to='/canvas' />}
          size='sm'
          variant='ghost'
          aria-label={t('Quick generation')}
          disabled={flow.locked}
        >
          <ArrowLeft />
          {t('Quick generation')}
        </Button>
        <span className='ic-divider' />
        <div className='ic-palette'>
          {(['text', 'image', 'video', 'scene'] as const).map((kind) => (
            <Button
              key={kind}
              variant='ghost'
              size='sm'
              draggable
              data-kind={kind}
              title={t('Drag onto the canvas or click to add')}
              onDragStart={(event) => {
                event.dataTransfer.setData(dragType, kind)
                event.dataTransfer.effectAllowed = 'copy'
              }}
              disabled={flow.locked || options.loading}
              onClick={() => flow.add(kind)}
            >
              <GripVertical />
              <StepLabel kind={kind} />
            </Button>
          ))}
        </div>
        <Button
          size='icon-sm'
          variant='ghost'
          disabled={flow.locked || flow.byId.size < 2}
          title={t('Arrange nodes')}
          aria-label={t('Arrange nodes')}
          onClick={flow.arrange}
        >
          <LayoutGrid />
        </Button>
        <KeyPicker options={options} disabled={flow.locked} />
        {job.generating ? (
          <Button
            className='ic-generate ic-stop'
            variant='destructive'
            onClick={job.stop}
          >
            <Square className='fill-current' />
            {t('Stop waiting')}
          </Button>
        ) : (
          <Button
            className='ic-generate'
            disabled={flow.locked || options.loading || !flow.pending}
            onClick={() => flow.prepare()}
            title={t('Run only new or changed nodes')}
          >
            <Play />
            {t('Run pending')} · {flow.pending}
          </Button>
        )}
      </section>
      {review && (
        <Billing
          options={options}
          plan={review}
          review={{
            close: flow.close,
            run: flow.run,
            disabled: !!planIssue(review, options),
          }}
        />
      )}
    </>
  )
}
