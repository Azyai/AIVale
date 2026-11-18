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
import { ArrowLeft, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import {
  useWorkspaceDateFormat,
  isCurrentWorkspaceWriteSession,
  type WorkspaceWriteSession,
} from '@/features/agent-platform/business-hall'

import { BusinessTaskReadError, getBusinessTask } from '../api'
import { useBusinessTaskQuery, useTaskActionLabels } from '../hooks'
import type { TaskAction } from '../schemas'
import { TaskActionDialog } from './task-action-dialog'
import { TaskEditor } from './task-editor'
import { TaskStatusBadge } from './task-status'

export function TaskDetail(props: {
  workspaceId: string
  taskId: string
  session: WorkspaceWriteSession
  onBack: () => void
  suspended?: boolean
}) {
  const { t } = useTranslation()
  const date = useWorkspaceDateFormat()
  const labels = useTaskActionLabels()
  const [action, setAction] = useState<{
    name: TaskAction
    applicationId?: string
  }>()
  const query = useBusinessTaskQuery({
    ...props,
    queryKey: ['detail', props.taskId],
    read: (signal) => getBusinessTask(props.workspaceId, props.taskId, signal),
  })
  if (
    !isCurrentWorkspaceWriteSession(props.session) ||
    (query.error instanceof BusinessTaskReadError &&
      [401, 403, 404].includes(query.error.status ?? 0))
  ) {
    return (
      <EmptyState
        title={t('This task is unavailable')}
        description={t(
          'Your workspace membership or access to this task may have changed.'
        )}
        action={
          <Button
            className='min-h-11 sm:min-h-0'
            variant='outline'
            onClick={props.onBack}
          >
            {t('Back to tasks')}
          </Button>
        }
      />
    )
  }
  if ((query.isError || query.fetchStatus === 'paused') && !query.data) {
    return (
      <ErrorState
        title={t('Unable to load this task')}
        description={t('Check your connection and try again.')}
        onRetry={() => {
          void query.refetch()
        }}
      />
    )
  }
  if (!query.data) return <LoadingState />
  const detail = query.data
  const task = detail.task
  const allowed = detail.allowed_actions
  const changed = () => {
    setAction(undefined)
    void query.refetch()
  }
  const applicationLabels = {
    active: t('Active application'),
    selected: t('Selected'),
    withdrawn: t('Withdrawn'),
    not_selected: t('Not selected'),
  }
  const deliveryLabels = {
    submitted:
      task.status === 'cancelled'
        ? t('Submitted before cancellation')
        : t('Awaiting acceptance'),
    rejected: t('Returned for changes'),
    accepted: t('Accepted'),
  }
  const suspended =
    props.suspended || query.isError || query.fetchStatus === 'paused'
  return (
    <>
      {(query.isError || query.fetchStatus === 'paused') && (
        <ErrorState
          title={t('Unable to refresh this task')}
          description={t(
            'Your unsaved input has been kept. Refresh to check the current task status.'
          )}
          onRetry={() => {
            void query.refetch()
          }}
        />
      )}
      <section
        hidden={suspended}
        inert={suspended}
        className='min-w-0'
        aria-label={t('Task details')}
      >
        <div className='mb-5 flex flex-wrap items-center justify-between gap-2'>
          <Button
            className='min-h-11 sm:min-h-0'
            variant='ghost'
            onClick={props.onBack}
          >
            <ArrowLeft aria-hidden='true' />
            {t('Back to tasks')}
          </Button>
          <Button
            className='min-h-11 sm:min-h-0'
            variant='outline'
            size='sm'
            disabled={query.isFetching}
            onClick={() => {
              void query.refetch()
            }}
          >
            <RefreshCw aria-hidden='true' />
            {t('Refresh')}
          </Button>
        </div>
        <header className='flex min-w-0 flex-col gap-3'>
          <div className='flex flex-wrap items-center gap-2'>
            <TaskStatusBadge status={task.status} />
            <span className='text-muted-foreground text-sm'>
              {task.kind === 'bounty'
                ? t('Internal bounty')
                : t('Business task')}
            </span>
          </div>
          <h2 className='text-2xl font-semibold break-words'>{task.title}</h2>
          <dl className='text-muted-foreground grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3'>
            <div>
              <dt>{t('Created by')}</dt>
              <dd className='text-foreground'>
                {t('User #{{id}}', { id: task.creator_user_id })}
              </dd>
            </div>
            <div>
              <dt>{t('Assignee')}</dt>
              <dd className='text-foreground'>
                {task.assignee_user_id
                  ? t('User #{{id}}', { id: task.assignee_user_id })
                  : t('Unassigned')}
              </dd>
            </div>
            <div>
              <dt>{t('Deadline')}</dt>
              <dd className='text-foreground'>
                {task.deadline_at
                  ? date.format(task.deadline_at)
                  : t('No deadline')}
              </dd>
            </div>
            {task.kind === 'bounty' && (
              <div>
                <dt>{t('Application deadline')}</dt>
                <dd className='text-foreground'>
                  {task.application_deadline_at
                    ? date.format(task.application_deadline_at)
                    : t('Not set')}
                </dd>
              </div>
            )}
          </dl>
          <div className='flex flex-wrap gap-2'>
            {allowed
              .filter((name) => name !== 'assign')
              .map((name) => (
                <Button
                  className='min-h-11 sm:min-h-0'
                  key={name}
                  variant={name === 'cancel' ? 'outline' : 'default'}
                  onClick={() => setAction({ name })}
                >
                  {labels[name]}
                </Button>
              ))}
          </div>
        </header>
        <Separator className='my-6' />
        <div className='grid min-w-0 gap-7 lg:grid-cols-2'>
          <section className='min-w-0'>
            <h3 className='mb-2 font-semibold'>{t('Task goal')}</h3>
            <p className='text-sm leading-relaxed [overflow-wrap:anywhere] break-words whitespace-pre-wrap'>
              {task.description}
            </p>
          </section>
          <section className='min-w-0'>
            <h3 className='mb-2 font-semibold'>{t('Acceptance criteria')}</h3>
            <p className='text-sm leading-relaxed [overflow-wrap:anywhere] break-words whitespace-pre-wrap'>
              {task.acceptance_criteria}
            </p>
          </section>
          {task.reward_note && (
            <section className='min-w-0 lg:col-span-2'>
              <h3 className='mb-2 font-semibold'>{t('Contribution note')}</h3>
              <p className='text-sm break-words whitespace-pre-wrap'>
                {task.reward_note}
              </p>
            </section>
          )}
        </div>
        {task.cancellation_reason && (
          <section className='mt-7 min-w-0'>
            <h3 className='mb-2 font-semibold'>{t('Cancellation reason')}</h3>
            <p className='text-sm break-words whitespace-pre-wrap'>
              {task.cancellation_reason}
            </p>
          </section>
        )}
        {task.kind === 'bounty' && (
          <section className='mt-8'>
            <h3 className='mb-3 font-semibold'>{t('Applications')}</h3>
            {detail.applications.length === 0 && (
              <p className='text-muted-foreground text-sm'>
                {t('No visible applications yet.')}
              </p>
            )}
            <ul className='divide-y'>
              {detail.applications.map((application) => (
                <li
                  key={application.id}
                  className='flex min-w-0 flex-col gap-3 py-4 sm:flex-row sm:justify-between'
                >
                  <div className='min-w-0'>
                    <div className='flex flex-wrap items-center gap-2'>
                      <span className='text-sm font-medium'>
                        {t('User #{{id}}', { id: application.user_id })}
                      </span>
                      <Badge variant='outline'>
                        {applicationLabels[application.status]}
                      </Badge>
                    </div>
                    {application.note && (
                      <p className='mt-2 text-sm [overflow-wrap:anywhere] break-words whitespace-pre-wrap'>
                        {application.note}
                      </p>
                    )}
                  </div>
                  {allowed.includes('assign') &&
                    application.status === 'active' && (
                      <Button
                        className='min-h-11 sm:min-h-0'
                        variant='outline'
                        onClick={() =>
                          setAction({
                            name: 'assign',
                            applicationId: application.id,
                          })
                        }
                      >
                        {t('Select assignee')}
                      </Button>
                    )}
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className='mt-8 min-w-0'>
          <h3 className='mb-3 font-semibold'>{t('Delivery history')}</h3>
          {detail.deliveries.length === 0 && (
            <p className='text-muted-foreground text-sm'>
              {t('No deliveries yet.')}
            </p>
          )}
          <Accordion
            multiple
            defaultValue={
              detail.deliveries.length
                ? [detail.deliveries.at(-1)?.id ?? '']
                : []
            }
          >
            {detail.deliveries.map((delivery) => (
              <AccordionItem value={delivery.id} key={delivery.id}>
                <AccordionTrigger>
                  <span className='flex flex-wrap items-center gap-2'>
                    {t('Delivery version {{version}}', {
                      version: delivery.version,
                    })}
                    <Badge variant='outline'>
                      {deliveryLabels[delivery.status]}
                    </Badge>
                    <span className='text-muted-foreground font-normal'>
                      {date.format(delivery.created_at)}
                    </span>
                  </span>
                </AccordionTrigger>
                <AccordionContent>
                  <div className='text-sm leading-relaxed [overflow-wrap:anywhere] break-words whitespace-pre-wrap'>
                    {delivery.content}
                  </div>
                  {delivery.run_id && (
                    <p className='text-muted-foreground mt-3 text-sm'>
                      {t('Related Run #{{id}}', { id: delivery.run_id })}
                    </p>
                  )}
                  {delivery.review_note && (
                    <div className='mt-4'>
                      <h4 className='font-medium'>{t('Review feedback')}</h4>
                      <p className='mt-1 break-words whitespace-pre-wrap'>
                        {delivery.review_note}
                      </p>
                    </div>
                  )}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
        {detail.events.length > 0 && (
          <Accordion className='mt-6'>
            <AccordionItem value='events'>
              <AccordionTrigger>{t('Task activity')}</AccordionTrigger>
              <AccordionContent>
                <ol className='space-y-3'>
                  {detail.events.map((event) => (
                    <li
                      key={event.id}
                      className='flex flex-wrap items-center gap-x-3 gap-y-1 text-sm'
                    >
                      <span>
                        {labels[event.operation as keyof typeof labels] ??
                          t('Task updated')}
                      </span>
                      <span className='text-muted-foreground'>
                        {t('User #{{id}}', { id: event.actor_user_id })} ·{' '}
                        {date.format(event.created_at)}
                      </span>
                    </li>
                  ))}
                </ol>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        )}
        {action?.name === 'edit' && (
          <TaskEditor
            {...props}
            kind={task.kind}
            task={task}
            onClose={() => setAction(undefined)}
            onSaved={changed}
            onAccessLost={() => {
              void query.refetch()
            }}
            onRefresh={() => {
              void query.refetch()
            }}
            suspended={suspended}
          />
        )}
        {action && action.name !== 'edit' && (
          <TaskActionDialog
            {...props}
            task={task}
            action={action.name}
            applicationId={action.applicationId}
            onClose={() => setAction(undefined)}
            onSaved={changed}
            onAccessLost={() => {
              void query.refetch()
            }}
            onRefresh={() => {
              void query.refetch()
            }}
            actionAvailable={allowed.includes(action.name)}
            suspended={suspended}
          />
        )}
      </section>
    </>
  )
}
