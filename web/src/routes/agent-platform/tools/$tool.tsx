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
  createFileRoute,
  Link,
  notFound,
  redirect,
} from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { defaultWorkspaceListSearch } from '@/features/agent-platform/lib/workspace-list-search'
import { workspaceIdSchema } from '@/features/agent-platform/lib/workspace-read-transport'
import { workbenchTools } from '@/features/agent-platform/workbench-tools'

export const Route = createFileRoute('/agent-platform/tools/$tool')({
  validateSearch: (
    search: Record<string, unknown>
  ): { workspace_id?: string } => ({
    workspace_id: workspaceIdSchema.safeParse(search.workspace_id).data,
  }),
  beforeLoad: ({ params, search }) => {
    if (params.tool !== 'agents') return
    if (search.workspace_id) {
      throw redirect({
        to: '/agent-platform/w/$workspace_id/agents',
        params: { workspace_id: search.workspace_id },
        search: { ...defaultWorkspaceListSearch, status: '', tag: '' },
        replace: true,
      })
    }
    throw redirect({
      to: '/agent-platform/workspaces',
      search: defaultWorkspaceListSearch,
      replace: true,
    })
  },
  loader: ({ params }) => {
    const tool = workbenchTools.find((entry) => entry.id === params.tool)
    if (!tool) throw notFound()
    return tool
  },
  component: WorkbenchToolPage,
})

function WorkbenchToolPage() {
  const { t } = useTranslation()
  const { title, description, icon: Icon } = Route.useLoaderData()
  const search = Route.useSearch()

  return (
    <section
      className='mt-7 border-t pt-6'
      aria-labelledby='workbench-tool-title'
    >
      <div className='flex flex-wrap items-center gap-3'>
        <Icon className='text-muted-foreground size-5' aria-hidden='true' />
        <h2 id='workbench-tool-title' className='text-xl font-semibold'>
          {t(title)}
        </h2>
        <Badge variant='secondary'>{t('In development')}</Badge>
      </div>
      <p className='text-muted-foreground mt-3 max-w-prose text-sm leading-relaxed'>
        {t(description)}
      </p>
      {search.workspace_id ? (
        <Link
          to='/agent-platform/w/$workspace_id/agents'
          params={{ workspace_id: search.workspace_id }}
          search={{ ...defaultWorkspaceListSearch, status: '', tag: '' }}
          className={buttonVariants({ variant: 'outline', className: 'mt-5' })}
        >
          {t('Back to Agents')}
        </Link>
      ) : (
        <Link
          to='/agent-platform/workspaces'
          search={defaultWorkspaceListSearch}
          className={buttonVariants({ variant: 'outline', className: 'mt-5' })}
        >
          {t('Choose a workspace')}
        </Link>
      )}
    </section>
  )
}
