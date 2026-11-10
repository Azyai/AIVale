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
import { CancelledError, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { FolderLock } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button, buttonVariants } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'

import {
  isCurrentWorkspaceWriteSession,
  type WorkspaceWriteSession,
} from '../lib/workspace-write-transport'
import { AgentRunApiError, listRuns } from './api'
import { RunInspector } from './components/run-inspector'
import { RunTable } from './components/run-table'
import { useRunSession } from './hooks/use-run-observation'
import {
  runIdSchema,
  runModeSchema,
  runStatusSchema,
  type RunListSearch,
} from './schemas'
import { DEFAULT_RUN_SEARCH } from './search'

export function RunListPage(props: {
  workspaceId: string
  search: RunListSearch
}) {
  const { t } = useTranslation()
  const session = useRunSession()
  return (
    <section className='mt-7 min-w-0' aria-label={t('Run history')}>
      <Link
        to='/agent-platform/w/$workspace_id'
        params={{ workspace_id: props.workspaceId }}
        search={{
          page: 1,
          page_size: 20,
          sort: 'created_at:desc,id:desc',
          q: '',
        }}
        className={buttonVariants({ variant: 'ghost', size: 'sm' })}
      >
        {t('Back to workspace')}
      </Link>
      <Separator className='my-5' />
      <header className='mb-5'>
        <h2 className='text-2xl font-semibold'>{t('Run history')}</h2>
        <p className='text-muted-foreground mt-1 max-w-prose text-sm'>
          {t('View runs and their execution status in this workspace.')}
        </p>
      </header>
      {session && runIdSchema.safeParse(props.workspaceId).success ? (
        <RunListSession
          key={JSON.stringify([
            session.userId,
            session.sessionId,
            props.workspaceId,
          ])}
          {...props}
          session={session}
        />
      ) : (
        <RunAccessState />
      )}
    </section>
  )
}

function RunListSession(props: {
  workspaceId: string
  search: RunListSearch
  session: WorkspaceWriteSession
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const query = useQuery({
    queryKey: [
      'agent-platform',
      'runs',
      props.session.userId,
      props.session.sessionId,
      props.workspaceId,
      'list',
      props.search,
    ],
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: 'always',
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    meta: { errorToast: false, errorRedirect: false },
    queryFn: async ({ signal }) => {
      if (signal.aborted || !isCurrentWorkspaceWriteSession(props.session)) {
        throw new CancelledError({ silent: true })
      }
      try {
        const page = await listRuns(props.workspaceId, props.search, signal)
        if (signal.aborted || !isCurrentWorkspaceWriteSession(props.session)) {
          throw new CancelledError({ silent: true })
        }
        return { kind: 'ready', page } as const
      } catch (error) {
        if (signal.aborted || !isCurrentWorkspaceWriteSession(props.session)) {
          throw new CancelledError({ silent: true })
        }
        if (
          error instanceof AgentRunApiError &&
          [401, 403, 404].includes(error.status ?? 0)
        ) {
          return { kind: 'unavailable' } as const
        }
        throw error
      }
    },
  })
  const change = (search: RunListSearch) => {
    void navigate({
      to: '/agent-platform/w/$workspace_id/runs',
      params: { workspace_id: props.workspaceId },
      search,
    })
  }
  if (
    !isCurrentWorkspaceWriteSession(props.session) ||
    query.data?.kind === 'unavailable'
  ) {
    return <RunAccessState />
  }
  if (query.isError || query.fetchStatus === 'paused') {
    return (
      <ErrorState
        title={t('Unable to load run history')}
        description={t('Check your connection and try again.')}
        onRetry={() => {
          void query.refetch()
        }}
      />
    )
  }
  if (
    !query.isFetchedAfterMount ||
    query.fetchStatus !== 'idle' ||
    query.data?.kind !== 'ready'
  ) {
    return <LoadingState message={t('Loading run history...')} />
  }
  return (
    <>
      <RunFilters search={props.search} onChange={change} />
      <RunTable
        page={query.data.page}
        search={props.search}
        onSearchChange={change}
        renderRunLink={(run) => (
          <Link
            to='/agent-platform/w/$workspace_id/runs/$run_id'
            params={{ workspace_id: props.workspaceId, run_id: run.id }}
            className='text-primary rounded-sm font-medium tabular-nums hover:underline focus-visible:outline focus-visible:outline-2'
          >
            {t('Run {{id}}', { id: run.id })}
          </Link>
        )}
      />
    </>
  )
}

function RunFilters(props: {
  search: RunListSearch
  onChange: (search: RunListSearch) => void
}) {
  const { t } = useTranslation()
  const statusId = useId()
  const modeId = useId()
  const statusLabels = {
    queued: t('Queued'),
    running: t('Running'),
    waiting_approval: t('Waiting for approval'),
    cancelling: t('Cancelling'),
    succeeded: t('Succeeded'),
    failed: t('Failed'),
    cancelled: t('Cancelled'),
    timed_out: t('Timed out'),
  }
  const statuses = [
    { value: 'all', label: t('All statuses') },
    ...runStatusSchema.options.map((status) => ({
      value: status,
      label: statusLabels[status],
    })),
  ]
  const modes = [
    { value: 'all', label: t('All modes') },
    { value: 'debug', label: t('Debug') },
    { value: 'production', label: t('Published version') },
  ]
  return (
    <div className='mb-5 flex flex-wrap items-end gap-3'>
      <div className='space-y-1.5'>
        <Label htmlFor={statusId}>{t('Filter by status')}</Label>
        <Select
          items={statuses}
          value={props.search.status ?? 'all'}
          onValueChange={(status) => {
            if (!status) return
            props.onChange({
              ...props.search,
              page: 1,
              status: runStatusSchema.safeParse(status).data,
            })
          }}
        >
          <SelectTrigger id={statusId} className='w-48 max-w-full'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent align='start' alignItemWithTrigger={false}>
            {statuses.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className='space-y-1.5'>
        <Label htmlFor={modeId}>{t('Filter by run mode')}</Label>
        <Select
          items={modes}
          value={props.search.mode ?? 'all'}
          onValueChange={(mode) => {
            if (!mode) return
            props.onChange({
              ...props.search,
              page: 1,
              mode: runModeSchema.safeParse(mode).data,
            })
          }}
        >
          <SelectTrigger id={modeId} className='w-48 max-w-full'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent align='start' alignItemWithTrigger={false}>
            {modes.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {props.search.agent_id && (
        <Button
          type='button'
          variant='outline'
          onClick={() =>
            props.onChange({ ...props.search, page: 1, agent_id: undefined })
          }
          aria-label={t('Clear Agent filter')}
        >
          {t('Agent {{id}}', { id: props.search.agent_id })} ·{' '}
          {t('Clear Agent filter')}
        </Button>
      )}
    </div>
  )
}

export function RunDetailPage(props: { workspaceId: string; runId: string }) {
  const { t } = useTranslation()
  const session = useRunSession()
  const valid =
    runIdSchema.safeParse(props.workspaceId).success &&
    runIdSchema.safeParse(props.runId).success
  return (
    <section className='mt-7 min-w-0' aria-label={t('Run details')}>
      <Link
        to='/agent-platform/w/$workspace_id/runs'
        params={{ workspace_id: props.workspaceId }}
        search={DEFAULT_RUN_SEARCH}
        className={buttonVariants({ variant: 'ghost', size: 'sm' })}
      >
        {t('Back to run history')}
      </Link>
      <Separator className='my-5' />
      {session && valid ? (
        <RunInspector
          workspaceId={props.workspaceId}
          runId={props.runId}
          session={session}
        />
      ) : (
        <RunAccessState />
      )}
    </section>
  )
}
function RunAccessState() {
  const { t } = useTranslation()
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
