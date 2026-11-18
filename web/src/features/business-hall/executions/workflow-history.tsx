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
import {
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { DataTablePage } from '@/components/data-table'
import { Button } from '@/components/ui/button'
import {
  useAgentWorkspace,
  workflowStatusKeys,
} from '@/features/agent-platform/business-hall'
import { toIntlLocale } from '@/i18n/languages'

import { listBusinessWorkflowRuns, type WorkflowRunSummary } from './api'
import { ExecutionAccessState, ExecutionQueryState } from './query-state'
import { useExecutionQuery } from './use-execution-query'
import { BusinessWorkflowDetail } from './workflow-detail'

export function WorkflowHistory(props: {
  workspaceId: string
  reviewPending?: boolean
}) {
  const { t, i18n } = useTranslation()
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<string>()
  const workspace = useAgentWorkspace(props.workspaceId)
  const canReadDetails =
    workspace.signedIn &&
    workspace.query.isFetchedAfterMount &&
    !workspace.query.isError &&
    workspace.query.fetchStatus !== 'paused' &&
    workspace.query.data?.kind === 'ready' &&
    workspace.query.data.workspace.effective_permissions.includes('agent:write')
  const lastSelected = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!selected && lastSelected.current) {
      document
        .getElementById(
          `business-workflow-${props.workspaceId}-${lastSelected.current}`
        )
        ?.focus()
    }
  }, [selected, props.workspaceId])
  const { query, unavailable, session } = useExecutionQuery(
    props.workspaceId,
    ['workflows', page, !!props.reviewPending],
    (signal) =>
      listBusinessWorkflowRuns(
        props.workspaceId,
        page,
        !!props.reviewPending,
        signal
      )
  )
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const columns = useMemo<ColumnDef<WorkflowRunSummary, unknown>[]>(
    () => [
      {
        accessorKey: 'id',
        header: t('Run ID'),
        meta: { mobileTitle: true },
        cell: ({ row }) => (
          <Button
            variant='link'
            disabled={!canReadDetails}
            id={`business-workflow-${props.workspaceId}-${row.original.id}`}
            className='h-auto min-h-11 max-w-full justify-start px-0 break-all whitespace-normal'
            onClick={() => {
              lastSelected.current = row.original.id
              setSelected(row.original.id)
            }}
            aria-expanded={selected === row.original.id}
          >
            {t('Workflow run {{id}}', { id: row.original.id })}
          </Button>
        ),
      },
      {
        accessorKey: 'status',
        header: t('Status'),
        meta: { mobileBadge: true },
        cell: ({ row }) =>
          t(
            row.original.awaiting_review
              ? 'Awaiting your review'
              : workflowStatusKeys[row.original.status]
          ),
      },
      { accessorKey: 'workflow_id', header: t('Workflow ID') },
      {
        accessorKey: 'created_at',
        header: t('Created'),
        cell: ({ row }) => (
          <time dateTime={new Date(row.original.created_at).toISOString()}>
            {new Intl.DateTimeFormat(locale, {
              dateStyle: 'medium',
              timeStyle: 'short',
            }).format(row.original.created_at)}
          </time>
        ),
      },
    ],
    [t, locale, selected, props.workspaceId, canReadDetails]
  )
  const data = query.data?.kind === 'ready' ? query.data.value : undefined
  const table = useReactTable({
    data: data?.items ?? [],
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
    rowCount: data?.total ?? 0,
    manualPagination: true,
    enableSorting: false,
    enableRowSelection: false,
    state: { pagination: { pageIndex: page - 1, pageSize: 20 } },
    onPaginationChange: (updater) => {
      const next =
        typeof updater === 'function'
          ? updater({ pageIndex: page - 1, pageSize: 20 })
          : updater
      setPage(next.pageIndex + 1)
      setSelected(undefined)
    },
  })
  if (unavailable) return <ExecutionAccessState />
  if (
    query.isError ||
    query.fetchStatus === 'paused' ||
    !query.isFetchedAfterMount ||
    !data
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
    <div className='min-w-0 space-y-6'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <h3 className='text-lg font-semibold'>
          {t(props.reviewPending ? 'Awaiting your review' : 'Workflow runs')}
        </h3>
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
      <DataTablePage
        table={table}
        columns={columns}
        fixedHeight={false}
        paginationInFooter={false}
        compactPagination
        emptyTitle={t(
          props.reviewPending ? 'No pending reviews' : 'No runs found'
        )}
        emptyDescription={t(
          props.reviewPending
            ? 'Workflow results that need your decision will appear here.'
            : 'Start a published workflow to see its execution here.'
        )}
      />
      {!canReadDetails && workspace.query.isFetchedAfterMount && (
        <p className='text-muted-foreground text-sm' role='status'>
          {t(
            'Workflow content and decisions require current workspace editing permission. Execution metadata remains available.'
          )}
        </p>
      )}
      {selected && canReadDetails && (
        <BusinessWorkflowDetail
          key={JSON.stringify([
            session?.userId,
            session?.sessionId,
            props.workspaceId,
            selected,
          ])}
          workspaceId={props.workspaceId}
          runId={selected}
          onChanged={() => {
            void query.refetch()
          }}
          onClose={() => {
            setSelected(undefined)
          }}
        />
      )}
    </div>
  )
}
