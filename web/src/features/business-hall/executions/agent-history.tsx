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
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import {
  DEFAULT_RUN_SEARCH,
  listRuns,
  RunTable,
  runStatusSchema,
  type RunListSearch,
} from '@/features/agent-platform/business-hall'

import { ExecutionAccessState, ExecutionQueryState } from './query-state'
import { useExecutionQuery } from './use-execution-query'

const statusKeys = {
  queued: 'Queued',
  running: 'Running',
  waiting_approval: 'Waiting for approval',
  cancelling: 'Cancelling',
  succeeded: 'Succeeded',
  failed: 'Failed',
  cancelled: 'Cancelled',
  timed_out: 'Timed out',
} as const

export function AgentHistory(props: { workspaceId: string }) {
  const { t } = useTranslation()
  const statusId = useId()
  const [search, setSearch] = useState<RunListSearch>(DEFAULT_RUN_SEARCH)
  const { query, unavailable } = useExecutionQuery(
    props.workspaceId,
    ['agents', search],
    (signal) => listRuns(props.workspaceId, search, signal)
  )
  if (unavailable) return <ExecutionAccessState />
  if (
    query.isError ||
    query.fetchStatus === 'paused' ||
    !query.isFetchedAfterMount ||
    query.data?.kind !== 'ready'
  ) {
    return (
      <ExecutionQueryState
        failed={query.isError || query.fetchStatus === 'paused'}
        onRetry={() => {
          void query.refetch()
        }}
      />
    )
  }
  return (
    <div className='min-w-0 space-y-5'>
      <div className='flex flex-wrap items-end justify-between gap-3'>
        <div className='space-y-2'>
          <Label htmlFor={statusId}>{t('Filter by status')}</Label>
          <NativeSelect
            id={statusId}
            className='[&_select]:min-h-11'
            value={search.status ?? ''}
            onChange={(event) =>
              setSearch({
                ...search,
                page: 1,
                status: runStatusSchema.safeParse(event.target.value).data,
              })
            }
          >
            <NativeSelectOption value=''>
              {t('All statuses')}
            </NativeSelectOption>
            {runStatusSchema.options.map((status) => (
              <NativeSelectOption key={status} value={status}>
                {t(statusKeys[status])}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <Button
          variant='outline'
          className='min-h-11'
          disabled={query.isFetching}
          onClick={() => {
            void query.refetch()
          }}
        >
          {t('Refresh')}
        </Button>
      </div>
      <RunTable
        page={query.data.value}
        search={search}
        onSearchChange={setSearch}
        renderRunLink={(run) => (
          <Link
            to='/agent-platform/w/$workspace_id/runs/$run_id'
            params={{ workspace_id: props.workspaceId, run_id: run.id }}
            className='text-primary inline-flex min-h-11 items-center rounded-sm font-medium underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2'
          >
            {t('Run {{id}}', { id: run.id })}
          </Link>
        )}
      />
    </div>
  )
}
