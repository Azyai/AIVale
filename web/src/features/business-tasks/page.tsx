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
import { Plus, RefreshCw, Search } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  isCurrentWorkspaceWriteSession,
  type AgentWorkspaceDetail,
  type WorkspaceWriteSession,
  useAgentWorkspace,
  useRunSession,
  isAgentWorkspaceId,
} from '@/features/agent-platform/business-hall'

import { BusinessTaskReadError, listBusinessTasks } from './api'
import { TaskDetail } from './components/task-detail'
import { TaskEditor } from './components/task-editor'
import { TaskTable } from './components/task-table'
import { useBusinessCapabilities, useBusinessTaskQuery } from './hooks'
import { taskStatusSchema, type TaskSearch } from './schemas'

export function BusinessTasksPage(props: {
  workspaceId: string
  view: 'tasks' | 'bounties'
}) {
  const { t } = useTranslation()
  const session = useRunSession()
  const capability = useBusinessCapabilities()
  const verified = useRef(false)
  if (capability.isSuccess && capability.isFetchedAfterMount) {
    verified.current = capability.data.enabled
  }
  const suspended = capability.isError || capability.fetchStatus === 'paused'
  const failure = suspended ? (
    <ErrorState
      title={t('Unable to check business task availability')}
      description={t('Check your connection and try again.')}
      onRetry={() => {
        void capability.refetch()
      }}
    />
  ) : null
  if (!verified.current && suspended) return failure
  if (!capability.isFetchedAfterMount) return <LoadingState />
  if (!verified.current) {
    return (
      <EmptyState
        title={t('Business task collaboration is not enabled')}
        description={t(
          'Your administrator can enable business tasks and internal bounties for this service.'
        )}
      />
    )
  }
  if (!session || !isAgentWorkspaceId(props.workspaceId)) {
    return (
      <EmptyState
        title={t('Workspace access required')}
        description={t(
          'Sign in and select an authorized workspace to view business tasks.'
        )}
      />
    )
  }
  return (
    <>
      {failure}
      <BusinessTaskSession
        key={JSON.stringify([
          session.userId,
          session.sessionId,
          props.workspaceId,
          props.view,
        ])}
        {...props}
        session={session}
        suspended={suspended}
      />
    </>
  )
}

function BusinessTaskSession(props: {
  workspaceId: string
  view: 'tasks' | 'bounties'
  session: WorkspaceWriteSession
  suspended: boolean
}) {
  const { t } = useTranslation()
  const id = useId()
  const [search, setSearch] = useState<TaskSearch>({
    page: 1,
    page_size: 20,
    q: '',
    status: '',
    mine: 'all',
    ...(props.view === 'bounties' ? { kind: 'bounty' as const } : {}),
  })
  const [queryInput, setQueryInput] = useState('')
  const [selected, setSelected] = useState<string>()
  const [creating, setCreating] = useState(false)
  const workspace = useAgentWorkspace(props.workspaceId)
  const verifiedWorkspace = useRef<AgentWorkspaceDetail>(undefined)
  if (
    workspace.query.data?.kind === 'ready' &&
    workspace.query.isFetchedAfterMount
  ) {
    verifiedWorkspace.current = workspace.query.data.workspace
  }
  const query = useBusinessTaskQuery({
    ...props,
    queryKey: ['list', search],
    read: (signal) => listBusinessTasks(props.workspaceId, search, signal),
  })
  const unavailable =
    !isCurrentWorkspaceWriteSession(props.session) ||
    (query.error instanceof BusinessTaskReadError &&
      [401, 403, 404].includes(query.error.status ?? 0)) ||
    workspace.query.data?.kind === 'unavailable' ||
    workspace.query.data?.kind === 'auth-required'
  if (unavailable) {
    return (
      <EmptyState
        title={t('Workspace access required')}
        description={t(
          'Your workspace membership or access to these tasks may have changed.'
        )}
      />
    )
  }
  const metadataFailed =
    workspace.query.data?.kind === 'error' ||
    workspace.query.isError ||
    workspace.query.fetchStatus === 'paused'
  const failure = metadataFailed ? (
    <ErrorState
      title={t('Unable to load workspace')}
      onRetry={() => {
        void workspace.query.refetch()
      }}
    />
  ) : null
  if (!verifiedWorkspace.current) return failure ?? <LoadingState />
  const suspended = props.suspended || metadataFailed
  const canCreate =
    verifiedWorkspace.current.status === 'active' &&
    verifiedWorkspace.current.current_role !== 'viewer' &&
    !(props.view === 'bounties' && verifiedWorkspace.current.personal)
  if (selected) {
    return (
      <>
        {failure}
        <TaskDetail
          key={selected}
          workspaceId={props.workspaceId}
          taskId={selected}
          session={props.session}
          onBack={() => setSelected(undefined)}
          suspended={suspended}
        />
      </>
    )
  }
  const statusLabels = {
    draft: t('Draft'),
    open: t('Open for work'),
    assigned: t('Assigned'),
    in_progress: t('In progress'),
    submitted: t('Awaiting acceptance'),
    accepted: t('Accepted'),
    cancelled: t('Cancelled'),
  }
  const mineLabels = {
    all: t('All tasks'),
    created: t('Created by me'),
    assigned: t('Assigned to me'),
    applied: t('Applied by me'),
  }
  return (
    <>
      {failure}
      <section
        hidden={suspended}
        inert={suspended}
        className='min-w-0'
        aria-label={
          props.view === 'bounties'
            ? t('Internal bounties')
            : t('Business tasks')
        }
      >
        <header className='mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-start'>
          <div>
            <h2 className='text-2xl font-semibold'>
              {props.view === 'bounties'
                ? t('Internal bounties')
                : t('Business tasks')}
            </h2>
            <p className='text-muted-foreground mt-2 max-w-prose text-sm'>
              {props.view === 'bounties'
                ? t(
                    'Publish a team request, select an applicant, and review their delivery in this workspace.'
                  )
                : t(
                    'Track goals, ownership, and delivery acceptance in this workspace.'
                  )}
            </p>
          </div>
          {canCreate && (
            <Button
              className='min-h-11 sm:min-h-0'
              onClick={() => setCreating(true)}
            >
              <Plus aria-hidden='true' />
              {props.view === 'bounties'
                ? t('Create internal bounty')
                : t('Create task')}
            </Button>
          )}
        </header>
        {props.view === 'bounties' && verifiedWorkspace.current.personal && (
          <p className='text-muted-foreground mb-5 text-sm'>
            {t('Internal bounties require a team workspace.')}
          </p>
        )}
        <div className='mb-5 flex flex-wrap items-end gap-3'>
          <form
            className='flex min-w-0 flex-1 items-end gap-2 sm:min-w-64'
            onSubmit={(event) => {
              event.preventDefault()
              setSearch({ ...search, q: queryInput.trim(), page: 1 })
            }}
          >
            <div className='min-w-0 flex-1'>
              <Label htmlFor={`${id}-search`} className='mb-2'>
                {t('Search tasks')}
              </Label>
              <Input
                id={`${id}-search`}
                value={queryInput}
                maxLength={160}
                onChange={(event) => setQueryInput(event.target.value)}
              />
            </div>
            <Button
              className='min-h-11 sm:min-h-0'
              type='submit'
              variant='outline'
              aria-label={t('Search tasks')}
            >
              <Search aria-hidden='true' />
            </Button>
          </form>
          <div>
            <Label htmlFor={`${id}-status`} className='mb-2'>
              {t('Status')}
            </Label>
            <Select
              value={search.status || 'all'}
              onValueChange={(value) => {
                setSearch({
                  ...search,
                  status: taskStatusSchema.safeParse(value).success
                    ? taskStatusSchema.parse(value)
                    : '',
                  page: 1,
                })
              }}
            >
              <SelectTrigger id={`${id}-status`} className='min-w-40'>
                <SelectValue>
                  {search.status
                    ? statusLabels[search.status]
                    : t('All statuses')}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value='all'>{t('All statuses')}</SelectItem>
                  {taskStatusSchema.options.map((status) => (
                    <SelectItem key={status} value={status}>
                      {statusLabels[status]}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor={`${id}-mine`} className='mb-2'>
              {t('Relationship')}
            </Label>
            <Select
              value={search.mine}
              onValueChange={(value) => {
                if (
                  value === 'all' ||
                  value === 'created' ||
                  value === 'assigned' ||
                  value === 'applied'
                ) {
                  setSearch({ ...search, mine: value, page: 1 })
                }
              }}
            >
              <SelectTrigger id={`${id}-mine`} className='min-w-36'>
                <SelectValue>{mineLabels[search.mine]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value='all'>{t('All tasks')}</SelectItem>
                  <SelectItem value='created'>{t('Created by me')}</SelectItem>
                  <SelectItem value='assigned'>
                    {t('Assigned to me')}
                  </SelectItem>
                  <SelectItem value='applied'>{t('Applied by me')}</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <Button
            className='min-h-11 sm:min-h-0'
            type='button'
            variant='outline'
            disabled={query.isFetching}
            onClick={() => {
              void query.refetch()
            }}
          >
            <RefreshCw aria-hidden='true' />
            {t('Refresh')}
          </Button>
        </div>
        {query.isError || query.fetchStatus === 'paused' ? (
          <ErrorState
            title={t('Unable to load business tasks')}
            description={t('Check your connection and try again.')}
            onRetry={() => {
              void query.refetch()
            }}
          />
        ) : null}
        {!query.isError && query.fetchStatus !== 'paused' && !query.data && (
          <LoadingState />
        )}
        {!query.isError && query.fetchStatus !== 'paused' && query.data && (
          <TaskTable
            page={query.data}
            search={search}
            isFetching={query.isFetching}
            onSearchChange={setSearch}
            onOpen={setSelected}
          />
        )}
        {creating && (
          <TaskEditor
            workspaceId={props.workspaceId}
            session={props.session}
            kind={props.view === 'bounties' ? 'bounty' : 'task'}
            onClose={() => setCreating(false)}
            onSaved={(receipt) => {
              setCreating(false)
              setSelected(receipt.task_id)
            }}
            onAccessLost={() => {
              void query.refetch()
              void workspace.query.refetch()
            }}
            suspended={suspended}
          />
        )}
      </section>
    </>
  )
}
