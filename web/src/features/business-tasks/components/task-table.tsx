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
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { DataTablePage } from '@/components/data-table'
import { Button } from '@/components/ui/button'
import { useWorkspaceDateFormat } from '@/features/agent-platform/business-hall'

import type { BusinessTask, BusinessTaskPage, TaskSearch } from '../schemas'
import { TaskStatusBadge } from './task-status'

export function TaskTable(props: {
  page: BusinessTaskPage
  search: TaskSearch
  isFetching: boolean
  onSearchChange: (search: TaskSearch) => void
  onOpen: (taskId: string) => void
}) {
  const { t } = useTranslation()
  const date = useWorkspaceDateFormat()
  const onOpen = props.onOpen
  const columns = useMemo<ColumnDef<BusinessTask, unknown>[]>(
    () => [
      {
        accessorKey: 'title',
        header: t('Task'),
        meta: { mobileTitle: true },
        cell: ({ row }) => (
          <Button
            variant='link'
            className='h-auto min-h-11 max-w-full justify-start p-0 text-left break-words whitespace-normal sm:min-h-0'
            onClick={() => onOpen(row.original.id)}
          >
            {row.original.title}
          </Button>
        ),
      },
      {
        accessorKey: 'status',
        header: t('Status'),
        meta: { mobileBadge: true },
        cell: ({ row }) => <TaskStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: 'kind',
        header: t('Type'),
        cell: ({ row }) =>
          row.original.kind === 'bounty'
            ? t('Internal bounty')
            : t('Business task'),
      },
      {
        accessorKey: 'assignee_user_id',
        header: t('Assignee'),
        cell: ({ row }) =>
          row.original.assignee_user_id
            ? t('User #{{id}}', { id: row.original.assignee_user_id })
            : t('Unassigned'),
      },
      {
        accessorKey: 'deadline_at',
        header: t('Deadline'),
        cell: ({ row }) =>
          row.original.deadline_at
            ? date.format(row.original.deadline_at)
            : t('No deadline'),
      },
      {
        accessorKey: 'updated_at',
        header: t('Updated'),
        cell: ({ row }) => date.format(row.original.updated_at),
      },
    ],
    [t, date, onOpen]
  )
  const table = useReactTable({
    data: props.page.items,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (task) => task.id,
    rowCount: props.page.total,
    manualPagination: true,
    enableSorting: false,
    enableRowSelection: false,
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
      isFetching={props.isFetching}
      toolbarProps={null}
      fixedHeight={false}
      paginationInFooter={false}
      compactPagination
      emptyTitle={t('No business tasks found')}
      emptyDescription={t('Create a draft or change the task filters.')}
    />
  )
}
