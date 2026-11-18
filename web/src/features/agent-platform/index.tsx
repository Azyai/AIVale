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
import { Users, UserRound, ArrowUpRight, Settings2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'

import { StudioWorkspaceCreate } from './components/studio-workspace-picker'
import type { WorkspaceListControls } from './components/workspace-list-filters'
import { useStudioDirectory } from './studio-catalog-api'

export function AgentPlatformWorkspaces(
  props: WorkspaceListControls & { onWorkspaceCreated: (id: string) => void }
) {
  const { t } = useTranslation()
  const directory = useStudioDirectory()
  const [kind, setKind] = useState('')
  const [search, setSearch] = useState(props.search.q)
  const rows = directory.workspaces.filter(
    (row) =>
      (!kind || row.personal === (kind === 'personal')) &&
      row.name.toLocaleLowerCase().includes(search.toLocaleLowerCase())
  )
  return (
    <section aria-label={t('Workspaces')}>
      <header className='studio-page-heading'>
        <div>
          <h2>{t('Workspaces')}</h2>
          <p>
            {t(
              'Organize your projects, manage members, and choose who can collaborate.'
            )}
          </p>
        </div>
        <StudioWorkspaceCreate onCreated={props.onWorkspaceCreated} />
      </header>
      <div className='studio-catalog-toolbar'>
        <Input
          aria-label={t('Search workspaces')}
          placeholder={t('Search workspaces')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <NativeSelect
          aria-label={t('Workspace type')}
          value={kind}
          onChange={(event) => setKind(event.target.value)}
        >
          <NativeSelectOption value=''>
            {t('Personal and team')}
          </NativeSelectOption>
          <NativeSelectOption value='personal'>
            {t('Personal')}
          </NativeSelectOption>
          <NativeSelectOption value='team'>{t('Team')}</NativeSelectOption>
        </NativeSelect>
      </div>
      {directory.query.isError && (
        <ErrorState onRetry={() => void directory.query.refetch()} />
      )}
      {!directory.query.isError && !directory.query.isFetchedAfterMount && (
        <LoadingState />
      )}
      {!directory.query.isError &&
        directory.query.isFetchedAfterMount &&
        rows.length === 0 && (
          <EmptyState
            title={t('No workspaces found')}
            description={t('Create a workspace or change your filters.')}
          />
        )}
      {!directory.query.isError &&
        directory.query.isFetchedAfterMount &&
        rows.length > 0 && (
          <div className='studio-space-directory'>
            {rows.map((workspace) => (
              <article key={workspace.id}>
                <div className='studio-space-icon'>
                  {workspace.personal ? (
                    <UserRound aria-hidden='true' />
                  ) : (
                    <Users aria-hidden='true' />
                  )}
                </div>
                <div className='studio-space-copy'>
                  <h3>{workspace.name}</h3>
                  <p>
                    {t(
                      workspace.personal
                        ? 'Personal workspace · Only you'
                        : 'Team workspace · Shared with selected members'
                    )}
                  </p>
                </div>
                <div className='studio-space-actions'>
                  <Button
                    variant='ghost'
                    render={
                      workspace.personal ? (
                        <Link to='/agent-platform/personal' />
                      ) : (
                        <Link
                          to='/agent-platform/w/$workspace_id'
                          params={{ workspace_id: workspace.id }}
                          search={props.search}
                        />
                      )
                    }
                  >
                    <Settings2 aria-hidden='true' />
                    {t(
                      workspace.personal ? 'Settings' : 'Members and settings'
                    )}
                  </Button>
                  <Button
                    variant='outline'
                    render={
                      <Link
                        to='/agent-platform/w/$workspace_id/agents'
                        params={{ workspace_id: workspace.id }}
                      />
                    }
                  >
                    {t('Open workspace')}
                    <ArrowUpRight aria-hidden='true' />
                  </Button>
                </div>
              </article>
            ))}
          </div>
        )}
    </section>
  )
}
