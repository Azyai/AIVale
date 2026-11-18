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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

import { WorkspaceDate } from '../components/workspace-display'
import { useWorkspaceDateFormat } from '../hooks/use-workspace-date-format'
import {
  credentialKindLabels,
  credentialStatusLabels,
  type Credential,
  type CredentialAction,
  type CredentialPage,
  type CredentialSearch,
} from './schemas'

export function CredentialTable(props: {
  page: CredentialPage
  search: CredentialSearch
  canWrite: boolean
  onSearchChange: (search: CredentialSearch) => void
  onAction: (mode: CredentialAction, credential: Credential) => void
}) {
  const { t } = useTranslation()
  const format = useWorkspaceDateFormat()
  const columns = useMemo<ColumnDef<Credential, unknown>[]>(
    () => [
      {
        accessorKey: 'name',
        header: t('Credential'),
        meta: { mobileTitle: true },
        cell: ({ row }) => (
          <div className='min-w-0'>
            <p className='font-medium [overflow-wrap:anywhere]'>
              {row.original.name}
            </p>
            <p className='text-muted-foreground mt-1 text-xs'>
              {t(credentialKindLabels[row.original.kind])} · {t('Secret set')}
            </p>
          </div>
        ),
      },
      {
        accessorKey: 'status',
        header: t('Status'),
        meta: { mobileBadge: true },
        cell: ({ row }) => (
          <Badge
            variant={row.original.status === 'active' ? 'secondary' : 'outline'}
          >
            {t(credentialStatusLabels[row.original.status])}
          </Badge>
        ),
      },
      {
        accessorKey: 'allowed_hosts',
        header: t('Allowed domains'),
        cell: ({ row }) => (
          <ul className='max-w-64 text-sm [overflow-wrap:anywhere]'>
            {row.original.allowed_hosts.map((host) => (
              <li key={host}>{host}</li>
            ))}
          </ul>
        ),
      },
      {
        accessorKey: 'expires_at',
        header: t('Expires'),
        cell: ({ row }) =>
          row.original.expires_at ? (
            <WorkspaceDate
              timestamp={row.original.expires_at}
              format={format}
            />
          ) : (
            t('No expiration')
          ),
      },
      {
        accessorKey: 'updated_at',
        header: t('Last updated'),
        cell: ({ row }) => (
          <WorkspaceDate timestamp={row.original.updated_at} format={format} />
        ),
      },
      {
        id: 'actions',
        header: t('Actions'),
        cell: ({ row }) => (
          <div className='flex flex-wrap gap-1'>
            {props.canWrite && row.original.status === 'active' && (
              <>
                <Button
                  size='sm'
                  variant='ghost'
                  onClick={() => props.onAction('edit', row.original)}
                  aria-label={t('Edit credential {{name}}', {
                    name: row.original.name,
                  })}
                >
                  {t('Edit')}
                </Button>
                <Button
                  size='sm'
                  variant='ghost'
                  onClick={() => props.onAction('rotate', row.original)}
                  aria-label={t('Rotate credential {{name}}', {
                    name: row.original.name,
                  })}
                >
                  {t('Rotate')}
                </Button>
              </>
            )}
            {row.original.status !== 'revoked' && (
              <Button
                size='sm'
                variant='ghost'
                className='text-destructive'
                onClick={() => props.onAction('revoke', row.original)}
                aria-label={t('Revoke credential {{name}}', {
                  name: row.original.name,
                })}
              >
                {t('Revoke')}
              </Button>
            )}
            {row.original.status === 'revoked' && (
              <span className='text-muted-foreground px-3 py-2 text-xs'>
                {t('Permanently revoked')}
              </span>
            )}
          </div>
        ),
      },
    ],
    [t, format, props]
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
        pageIndex: props.search.page - 1,
        pageSize: props.search.page_size,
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
      toolbar={null}
    />
  )
}
