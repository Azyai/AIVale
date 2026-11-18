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
import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { getCoreRowModel, useReactTable } from '@tanstack/react-table'
import { ArrowUpRight, Settings2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { DataTablePagination } from '@/components/data-table'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'

import { TeamAvatar } from '../../collaboration/team-avatar'
import type { WorkspaceWriteSession } from '../../lib/workspace-write-transport'
import { getAgent } from '../api'
import { usePrivateAgentQuery } from '../queries'
import type { AgentListSearch, AgentPage, AgentSummary } from '../schemas'
import { AgentVersionActionDialog } from './version-action-dialog'

type CatalogProps = {
  workspaceId: string
  page: AgentPage
  search: AgentListSearch
  mayWrite: boolean
  session: WorkspaceWriteSession | undefined
  onSearchChange: (search: AgentListSearch) => void
}

function AgentCard(
  props: Omit<CatalogProps, 'page' | 'onSearchChange'> & { agent: AgentSummary }
) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const detail = usePrivateAgentQuery(
    ['detail', props.workspaceId, props.agent.id],
    props.session,
    Boolean(props.session),
    (signal) => getAgent(props.workspaceId, props.agent.id, signal)
  )
  const description =
    detail.isFetchedAfterMount &&
    detail.fetchStatus === 'idle' &&
    detail.data?.kind === 'ready'
      ? detail.data.data.description
      : ''
  const params = { workspace_id: props.workspaceId, agent_id: props.agent.id }
  const archived = props.agent.status === 'archived'
  return (
    <article className='studio-agent-card'>
      <div className='flex items-start justify-between gap-3'>
        <TeamAvatar className='studio-agent-avatar' />
        <Badge variant='secondary'>
          {t(
            { active: 'Active', disabled: 'Disabled', archived: 'Deleted' }[
              props.agent.status
            ]
          )}
        </Badge>
      </div>
      <h3>
        {archived ? (
          props.agent.name
        ) : (
          <Link
            to='/agent-platform/w/$workspace_id/agents/$agent_id'
            params={params}
            search={props.search}
          >
            {props.agent.name}
          </Link>
        )}
      </h3>
      <p className='studio-agent-description'>
        {description ||
          t('Your custom Agent, ready to shape around your work.')}
      </p>
      <div className='studio-agent-meta'>
        {t(props.agent.current_version_id ? 'Published' : 'Draft')}
        <span aria-hidden='true'>·</span>
        {t('Single Agent')}
      </div>
      <footer>
        {!archived && (
          <Link
            to='/agent-platform/w/$workspace_id/agents/$agent_id'
            params={params}
            search={props.search}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            {t('Open Agent')}
            <ArrowUpRight aria-hidden='true' />
          </Link>
        )}
        {props.mayWrite && !archived && (
          <Link
            to='/agent-platform/w/$workspace_id/agents/$agent_id/edit'
            params={params}
            search={props.search}
            className='studio-configure-link'
          >
            <Settings2 className='size-4' aria-hidden='true' />
            {t('Configure Agent')}
          </Link>
        )}
        {props.mayWrite && props.session && !archived && (
          <AgentVersionActionDialog
            workspaceId={props.workspaceId}
            agentId={props.agent.id}
            session={props.session}
            action='archive'
            verified={props.mayWrite}
            onAccessLost={() =>
              void client.invalidateQueries({ queryKey: ['agent-platform'] })
            }
            onChanged={() =>
              void client.invalidateQueries({ queryKey: ['agent-platform'] })
            }
          />
        )}
        {archived && (
          <Link
            to='/agent-platform/w/$workspace_id/agents/$agent_id/versions'
            params={params}
            search={{ ...props.search, version_page: 1, version_page_size: 20 }}
          >
            {t('Version history')}
          </Link>
        )}
      </footer>
    </article>
  )
}

export function AgentCatalog(props: CatalogProps) {
  const table = useReactTable({
    data: props.page.items,
    columns: [],
    getCoreRowModel: getCoreRowModel(),
    rowCount: props.page.total,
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
    <>
      <div className='studio-agent-grid'>
        {props.page.items.map((agent) => (
          <AgentCard key={agent.id} {...props} agent={agent} />
        ))}
      </div>
      <DataTablePagination table={table} compact />
    </>
  )
}
