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
import { ArrowRight, FolderKanban, UserRound } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  defaultWorkspaceListSearch,
  useAgentWorkspaces,
  usePersonalWorkspace,
  type WorkspaceListSearch,
} from '@/features/agent-platform/business-hall'

import { businessPaths, type BusinessArea } from './navigation'

/** Each page comes from the authorized server query; never aggregate workspaces. */
export function BusinessWorkspacePicker(props: { area: BusinessArea }) {
  const { t } = useTranslation()
  const [search, setSearch] = useState<WorkspaceListSearch>({
    ...defaultWorkspaceListSearch,
  })
  const [text, setText] = useState('')
  const workspaces = useAgentWorkspaces(search)
  const personal = usePersonalWorkspace()
  const query = workspaces.query
  const personalId =
    personal.query.data?.kind === 'ready'
      ? personal.query.data.workspace?.workspace_id
      : null
  const currentPage =
    query.isFetchedAfterMount &&
    !query.isError &&
    query.fetchStatus !== 'paused'
      ? query.data
      : undefined

  return (
    <section aria-labelledby='business-workspace-heading' className='min-w-0'>
      <h2 id='business-workspace-heading' className='text-xl font-semibold'>
        {t('Choose a workspace')}
      </h2>
      <p className='text-muted-foreground mt-2 max-w-prose text-sm'>
        {t('Requests, runs, and reviews stay inside the selected workspace.')}
      </p>
      {personalId &&
        !personal.query.isError &&
        personal.query.isFetchedAfterMount &&
        personal.query.fetchStatus !== 'paused' && (
          <Link
            to={businessPaths[props.area]}
            params={{ workspace_id: personalId }}
            className='hover:bg-muted focus-visible:ring-ring mt-5 flex min-h-16 items-center gap-3 rounded-lg border p-4 focus-visible:ring-2'
          >
            <UserRound aria-hidden className='size-5 shrink-0' />
            <span className='min-w-0 flex-1 font-medium break-words'>
              {t('Personal workspace')}
            </span>
            <ArrowRight aria-hidden className='size-4 shrink-0' />
          </Link>
        )}
      <form
        className='mt-6 flex flex-wrap items-end gap-2'
        onSubmit={(event) => {
          event.preventDefault()
          setSearch({ ...search, page: 1, q: text.trim() })
        }}
      >
        <div className='min-w-0 flex-1 basis-56 space-y-2'>
          <Label htmlFor='business-workspace-search'>
            {t('Search workspaces')}
          </Label>
          <Input
            id='business-workspace-search'
            className='h-11'
            value={text}
            maxLength={128}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <Button type='submit' variant='outline' className='min-h-11'>
          {t('Search')}
        </Button>
      </form>
      {(query.isError || query.fetchStatus === 'paused') && (
        <ErrorState
          title={t('Unable to load workspaces')}
          description={t('Check your connection and try again.')}
          onRetry={() => void query.refetch()}
        />
      )}
      {query.isPending && query.fetchStatus !== 'paused' && (
        <LoadingState message={t('Loading workspaces...')} />
      )}
      {currentPage && currentPage.items.length === 0 && (
        <EmptyState
          icon={FolderKanban}
          title={t('No matching workspaces')}
          description={t(
            'Choose another search or manage your workspaces in the workbench.'
          )}
          action={
            <Link
              to='/agent-platform/workspaces'
              className={buttonVariants({ variant: 'outline' })}
            >
              {t('Manage workspaces')}
            </Link>
          }
        />
      )}
      {currentPage && currentPage.items.length > 0 && (
        <ul className='mt-4 divide-y rounded-lg border px-4'>
          {currentPage.items.map((workspace) => (
            <li key={workspace.id}>
              <Link
                to={businessPaths[props.area]}
                params={{ workspace_id: workspace.id }}
                className='hover:text-primary focus-visible:ring-ring flex min-h-20 items-center gap-4 py-4 focus-visible:ring-2'
              >
                <FolderKanban aria-hidden className='size-5 shrink-0' />
                <div className='min-w-0 flex-1'>
                  <span className='block font-medium break-words'>
                    {workspace.name}
                  </span>
                  <span className='text-muted-foreground text-sm'>
                    {workspace.status === 'suspended'
                      ? t('Suspended')
                      : t('Active')}
                  </span>
                </div>
                <ArrowRight aria-hidden className='size-4 shrink-0' />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {currentPage && (
        <div
          className='mt-4 flex flex-wrap items-center justify-end gap-2'
          aria-label={t('Workspace pages')}
        >
          <Button
            variant='outline'
            className='min-h-11'
            disabled={search.page <= 1 || query.isFetching}
            onClick={() => setSearch({ ...search, page: search.page - 1 })}
          >
            {t('Previous')}
          </Button>
          <span className='px-2 text-sm tabular-nums'>
            {t('Page {{page}}', { page: search.page })}
          </span>
          <Button
            variant='outline'
            className='min-h-11'
            disabled={
              search.page * search.page_size >= currentPage.total ||
              query.isFetching
            }
            onClick={() => setSearch({ ...search, page: search.page + 1 })}
          >
            {t('Next')}
          </Button>
        </div>
      )}
    </section>
  )
}
