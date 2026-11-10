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
import { useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { DataTablePage } from '@/components/data-table'

import { WorkspaceDate } from '../../components/workspace-display'
import { useWorkspaceDateFormat } from '../../hooks/use-workspace-date-format'
import type { RunListSearch, RunPage, RunSummary } from '../schemas'
import { RunStatusBadge } from './run-status'

export function RunTable(props: {
  page: RunPage
  search: RunListSearch
  onSearchChange: (search: RunListSearch) => void
  renderRunLink: (run: RunSummary) => ReactNode
}) {
  const { t } = useTranslation()
  const date = useWorkspaceDateFormat()
  const renderRunLink = props.renderRunLink
  const columns = useMemo<ColumnDef<RunSummary, unknown>[]>(
    () => [
      {
        accessorKey: 'id',
        header: t('Run ID'),
        meta: { mobileTitle: true },
        cell: ({ row }) => renderRunLink(row.original),
      },
      {
        accessorKey: 'status',
        header: t('Status'),
        meta: { mobileBadge: true },
        cell: ({ row }) => <RunStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: 'agent_id',
        header: t('Agent ID'),
        cell: ({ row }) => (
          <span className='tabular-nums'>{row.original.agent_id}</span>
        ),
      },
      {
        accessorKey: 'mode',
        header: t('Execution mode'),
        cell: ({ row }) =>
          row.original.mode === 'debug' ? t('Debug') : t('Published version'),
      },
      {
        accessorKey: 'usage_state',
        header: t('Usage status'),
        cell: ({ row }) => {
          const labels = {
            pending: t('Awaiting settlement'),
            partial: t('Partially settled'),
            final: t('Settled'),
            reconciliation_required: t('Needs reconciliation'),
          }
          return labels[row.original.usage_state]
        },
      },
      {
        accessorKey: 'created_at',
        header: t('Created'),
        cell: ({ row }) => (
          <WorkspaceDate timestamp={row.original.created_at} format={date} />
        ),
      },
    ],
    [t, renderRunLink, date]
  )
  const table = useReactTable({
    data: props.page.items,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
    rowCount: props.page.total,
    enableSorting: false,
    manualPagination: true,
    state: {
      pagination: {
        pageIndex: props.page.page - 1,
        pageSize: props.page.page_size,
      },
    },
    onPaginationChange: (updater) => {
      const next =
        typeof updater === 'function'
          ? updater(table.getState().pagination)
          : updater
      props.onSearchChange({
        ...props.search,
        page: next.pageIndex + 1,
        page_size: next.pageSize,
      })
    },
  })
  return (
    <DataTablePage
      table={table}
      columns={columns}
      fixedHeight={false}
      paginationInFooter={false}
      compactPagination
      emptyTitle={t('No runs found')}
      emptyDescription={t(
        'Create a debug run from an Agent editor, or change your filters.'
      )}
    />
  )
}
