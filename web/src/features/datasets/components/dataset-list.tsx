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
import { Database, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { StaticDataTable, StaticRowActions } from '@/components/data-table'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import type { Dataset, DatasetPage, DatasetSearch } from '../schemas'
import { DatasetPagination } from './pagination'

export function DatasetList(props: {
  page?: DatasetPage
  search: DatasetSearch
  loading: boolean
  failed: boolean
  canWrite: boolean
  onSearch: (search: DatasetSearch) => void
  onRetry: () => void
  onCreate: () => void
  onOpen: (dataset: Dataset) => void
  onEdit: (dataset: Dataset) => void
  onDelete: (dataset: Dataset) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const [draft, setDraft] = useState(props.search.q)
  let content
  if (props.failed) {
    content = (
      <ErrorState
        title={t('Unable to load datasets')}
        description={t(
          'Check your connection and workspace access, then try again.'
        )}
        onRetry={props.onRetry}
      />
    )
  } else if (props.loading || !props.page) {
    content = <LoadingState message={t('Loading datasets...')} />
  } else if (props.page.items.length === 0) {
    content = (
      <EmptyState
        icon={Database}
        title={t(props.search.q ? 'No matching datasets' : 'No datasets yet')}
        description={t(
          props.search.q
            ? 'Try another name or clear the search.'
            : 'Create a dataset, then upload a text file to preserve its first version.'
        )}
        action={
          props.canWrite && !props.search.q ? (
            <Button onClick={props.onCreate}>
              <Plus aria-hidden='true' />
              {t('Create dataset')}
            </Button>
          ) : undefined
        }
      />
    )
  } else {
    content = (
      <StaticDataTable
        data={props.page.items}
        getRowKey={(row) => row.id}
        columns={[
          {
            id: 'name',
            header: t('Name'),
            cell: (row) => (
              <div className='max-w-lg space-y-1'>
                <Button
                  variant='link'
                  className='h-auto max-w-full justify-start p-0 text-left [overflow-wrap:anywhere] whitespace-normal'
                  onClick={() => props.onOpen(row)}
                >
                  {row.name}
                </Button>
                {row.description && (
                  <p className='text-muted-foreground line-clamp-2 text-sm [overflow-wrap:anywhere]'>
                    {row.description}
                  </p>
                )}
              </div>
            ),
          },
          {
            id: 'purpose',
            header: t('Purpose'),
            cell: (row) => (
              <span>
                {t(
                  {
                    general: 'General',
                    evaluation: 'Evaluation',
                    retrieval: 'Retrieval',
                  }[row.purpose]
                )}
              </span>
            ),
          },
          {
            id: 'updated_at',
            header: t('Updated'),
            cell: (row) => new Date(row.updated_at).toLocaleString(locale),
          },
          {
            id: 'actions',
            header: <span className='sr-only'>{t('Actions')}</span>,
            cell: (row) => (
              <StaticRowActions
                editLabel={t('Edit dataset')}
                deleteLabel={t('Delete dataset')}
                menuLabel={t('Dataset actions')}
                editDisabled={!props.canWrite}
                deleteDisabled={!props.canWrite}
                onEdit={() => props.onEdit(row)}
                onDelete={() => props.onDelete(row)}
              />
            ),
          },
        ]}
      />
    )
  }
  return (
    <section className='space-y-5' aria-label={t('Datasets')}>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <div>
          <h2 className='text-xl font-semibold'>{t('Datasets')}</h2>
          {props.page && !props.failed && (
            <p className='text-muted-foreground text-sm'>
              {t('{{count}} datasets', {
                count: props.page.total,
                formattedCount: formatNumber(props.page.total, locale),
              })}
            </p>
          )}
        </div>
        <Button disabled={!props.canWrite} onClick={props.onCreate}>
          <Plus aria-hidden='true' />
          {t('Create dataset')}
        </Button>
      </div>
      <form
        className='flex max-w-lg items-center gap-2'
        role='search'
        onSubmit={(event) => {
          event.preventDefault()
          props.onSearch({ ...props.search, page: 1, q: draft.trim() })
        }}
      >
        <Input
          aria-label={t('Search datasets')}
          placeholder={t('Search datasets by name')}
          value={draft}
          maxLength={128}
          onChange={(event) => setDraft(event.currentTarget.value)}
        />
        <Button type='submit' variant='outline'>
          <Search aria-hidden='true' />
          <span className='sr-only sm:not-sr-only'>{t('Search')}</span>
        </Button>
      </form>
      {content}
      {props.page && !props.failed && (
        <DatasetPagination
          page={props.search.page}
          pageSize={props.search.page_size}
          total={props.page.total}
          onChange={(page, page_size) =>
            props.onSearch({ ...props.search, page, page_size })
          }
        />
      )}
    </section>
  )
}
