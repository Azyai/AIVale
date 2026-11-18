/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { Link } from '@tanstack/react-router'
import { FolderLock, RefreshCw } from 'lucide-react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { toIntlLocale } from '@/i18n/languages'
import { formatQuotaWithCurrency } from '@/lib/currency'
import { formatNumber } from '@/lib/format'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { WorkspaceDate } from '../../components/workspace-display'
import { useWorkspaceDateFormat } from '../../hooks/use-workspace-date-format'
import type { WorkspaceWriteSession } from '../../lib/workspace-write-transport'
import { isTerminalRun, useRunObservation } from '../hooks/use-run-observation'
import { RunActivity } from './run-activity'
import { AgentRunAnswer } from './run-answer'
import { RunCancellation } from './run-cancellation'
import { RunStatusBadge } from './run-status'

export function RunInspector(props: {
  workspaceId: string
  runId: string
  session: WorkspaceWriteSession
  compact?: boolean
  presentation?: 'app'
  onAccessLost?: () => void
}) {
  return (
    <RunInspectorSession
      key={JSON.stringify([
        props.session.userId,
        props.session.sessionId,
        props.workspaceId,
        props.runId,
      ])}
      {...props}
    />
  )
}

function RunInspectorSession(props: {
  workspaceId: string
  runId: string
  session: WorkspaceWriteSession
  compact?: boolean
  presentation?: 'app'
  onAccessLost?: () => void
}) {
  const observation = useRunObservation(
    props.workspaceId,
    props.runId,
    props.session
  )
  const onAccessLost = props.onAccessLost
  useEffect(() => {
    if (observation.unavailable) onAccessLost?.()
  }, [observation.unavailable, onAccessLost])
  return (
    <>
      <RunCancellation
        workspaceId={props.workspaceId}
        runId={props.runId}
        session={props.session}
        run={observation.run}
        onRefresh={observation.refresh}
      />
      <RunInspectorContent {...props} observation={observation} />
    </>
  )
}

function RunInspectorContent(props: {
  workspaceId: string
  observation: ReturnType<typeof useRunObservation>
  presentation?: 'app'
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  useSystemConfigStore((state) => state.config.currency)
  const date = useWorkspaceDateFormat()
  const observation = props.observation
  const run = observation.run
  if (observation.unavailable) {
    return (
      <EmptyState
        icon={FolderLock}
        title={t('Run access is unavailable')}
        description={t(
          'This run may not exist, or your permissions may have changed.'
        )}
      />
    )
  }
  if (observation.oversized) {
    return (
      <ErrorState
        title={t('Run output is too large to display')}
        description={t(
          'The output exceeds the inline limit. Open run history to check its status.'
        )}
        action={
          <Link
            to='/agent-platform/w/$workspace_id'
            params={{ workspace_id: props.workspaceId }}
            search={{
              page: 1,
              page_size: 20,
              sort: 'created_at:desc,id:desc',
              q: '',
            }}
            className={buttonVariants({ variant: 'outline' })}
          >
            {t('Back to workspace')}
          </Link>
        }
      />
    )
  }
  if (observation.query.isError || observation.query.fetchStatus === 'paused') {
    return (
      <ErrorState
        title={t('Unable to load this run')}
        description={t('Check your connection and try again.')}
        onRetry={observation.refresh}
      />
    )
  }
  if (!run) {
    return <LoadingState message={t('Checking run access and status...')} />
  }
  const terminal = isTerminalRun(run.status)
  const usageLabels = {
    pending: t('Awaiting settlement'),
    partial: t('Partially settled'),
    final: t('Settled'),
    reconciliation_required: t('Needs reconciliation'),
  }
  let confirmedCost = t('Awaiting settlement')
  if (run.usage_state === 'reconciliation_required') {
    confirmedCost = t('Needs reconciliation')
  }
  if (
    run.consumed_quota !== null &&
    (run.usage_state === 'final' || Number(run.consumed_quota) > 0)
  ) {
    confirmedCost = formatQuotaWithCurrency(Number(run.consumed_quota), {
      locale,
    })
  }
  let noOutput = t('Output will appear after the run completes.')
  if (terminal) noOutput = t('This run did not return any output.')
  if (!run.content_allowed) {
    noOutput = t(
      'You can view this run status, but do not have permission to view its output.'
    )
  }
  const connectionLabels = {
    connecting: t('Connecting to activity...'),
    live: t('Live activity connected'),
    reconnecting: t('Reconnecting to activity...'),
    ended: t('Activity is up to date'),
    stopped: t('Activity connection paused'),
  }
  if (props.presentation === 'app') {
    return (
      <AgentRunAnswer
        run={run}
        observation={observation}
        confirmedCost={confirmedCost}
        usageLabel={usageLabels[run.usage_state]}
        noOutput={noOutput}
      />
    )
  }
  return (
    <article className='min-w-0' aria-label={t('Run details')}>
      <header className='mb-6 flex flex-wrap items-start justify-between gap-3'>
        <div className='min-w-0'>
          <div className='flex flex-wrap items-center gap-3'>
            <h2 className='text-xl font-semibold [overflow-wrap:anywhere]'>
              {t('Run {{id}}', { id: run.id })}
            </h2>
            <RunStatusBadge status={run.status} />
          </div>
          <p className='text-muted-foreground mt-2 text-sm'>
            {t('Agent {{id}}', { id: run.agent_id })} ·{' '}
            {run.mode === 'debug'
              ? t('Saved draft debug run')
              : t('Published version run')}{' '}
            · {t('Version {{id}}', { id: run.agent_version_id })}
          </p>
        </div>
        <div className='flex flex-wrap gap-2'>
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={observation.refresh}
          >
            <RefreshCw aria-hidden='true' />
            {t('Refresh')}
          </Button>
        </div>
      </header>
      {run.error_code && (
        <Alert variant='destructive' className='mb-6'>
          <AlertTitle>
            {run.error_code === 'CALL_OUTCOME_UNKNOWN' ||
            run.error_code === 'AG_RECONCILIATION_PENDING'
              ? t('The model call needs reconciliation')
              : t('The run did not complete normally')}
          </AlertTitle>
          <AlertDescription>
            {t(
              'Review the activity and billing status before starting another run.'
            )}
          </AlertDescription>
        </Alert>
      )}
      <div className='grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_16rem]'>
        <div className='min-w-0 space-y-6'>
          <section aria-label={t('Run output')} className='min-w-0'>
            <div className='mb-3 flex items-center justify-between gap-3'>
              <h3 className='font-semibold'>{t('Run output')}</h3>
              {run.content_allowed && run.result?.text && (
                <CopyButton
                  value={run.result.text}
                  size='sm'
                  variant='outline'
                  aria-label={t('Copy run output')}
                >
                  {t('Copy')}
                </CopyButton>
              )}
            </div>
            {run.content_allowed && run.result?.text ? (
              <pre className='bg-muted/40 max-h-[32rem] overflow-auto overscroll-contain rounded-lg border p-4 text-sm leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap'>
                {run.result.text}
              </pre>
            ) : (
              <p className='text-muted-foreground rounded-lg border border-dashed px-4 py-8 text-sm'>
                {noOutput}
              </p>
            )}
          </section>
          <RunActivity
            events={observation.events}
            trimmed={observation.trimmed}
            cursorReset={observation.cursorReset}
          />
          <div className='flex flex-wrap items-center justify-between gap-2 text-xs'>
            <p className='text-muted-foreground' role='status'>
              {connectionLabels[observation.connection]}
            </p>
            {observation.connection === 'stopped' && (
              <Button variant='ghost' size='sm' onClick={observation.refresh}>
                {t('Reconnect activity')}
              </Button>
            )}
          </div>
        </div>
        <aside
          className='min-w-0 border-t pt-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6'
          aria-label={t('Run summary')}
        >
          <h3 className='font-semibold'>{t('Run summary')}</h3>
          <dl className='mt-4 space-y-4 text-sm'>
            <div>
              <dt className='text-muted-foreground'>{t('Created')}</dt>
              <dd className='mt-1'>
                <WorkspaceDate timestamp={run.created_at} format={date} />
              </dd>
            </div>
            {run.started_at !== null && (
              <div>
                <dt className='text-muted-foreground'>{t('Started')}</dt>
                <dd className='mt-1'>
                  <WorkspaceDate timestamp={run.started_at} format={date} />
                </dd>
              </div>
            )}
            {run.finished_at !== null && (
              <div>
                <dt className='text-muted-foreground'>{t('Finished')}</dt>
                <dd className='mt-1'>
                  <WorkspaceDate timestamp={run.finished_at} format={date} />
                </dd>
              </div>
            )}
            <div>
              <dt className='text-muted-foreground'>
                {t('Steps / model calls')}
              </dt>
              <dd className='mt-1 tabular-nums'>
                {formatNumber(run.step_count, locale)} /{' '}
                {formatNumber(run.model_call_count, locale)}
              </dd>
            </div>
            <div>
              <dt className='text-muted-foreground'>{t('Billing status')}</dt>
              <dd className='mt-1 font-medium'>
                {usageLabels[run.usage_state]}
              </dd>
            </div>
            {run.usage_allowed ? (
              <>
                <div>
                  <dt className='text-muted-foreground'>
                    {run.usage_state === 'final'
                      ? t('Settled cost')
                      : t('Confirmed cost')}
                  </dt>
                  <dd className='mt-1 font-medium tabular-nums'>
                    {confirmedCost}
                  </dd>
                </div>
                {run.reserved_quota !== null &&
                  Number(run.reserved_quota) > 0 && (
                    <div>
                      <dt className='text-muted-foreground'>
                        {t('Reserved budget')}
                      </dt>
                      <dd className='mt-1 tabular-nums'>
                        {formatQuotaWithCurrency(Number(run.reserved_quota), {
                          locale,
                        })}
                      </dd>
                    </div>
                  )}
              </>
            ) : (
              <div>
                <dt className='sr-only'>{t('Cost')}</dt>
                <dd className='text-muted-foreground'>
                  {t('You do not have permission to view costs.')}
                </dd>
              </div>
            )}
          </dl>
        </aside>
      </div>
    </article>
  )
}
