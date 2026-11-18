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
import {
  Network,
  Plus,
  ArrowUpRight,
  Users,
  UserRound,
  Search,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import { usePrivateAgentQuery } from '../agents/queries'
import { StudioWorkspaceCreate } from '../components/studio-workspace-picker'
import {
  listWorkflowCatalog,
  useStudioDirectory,
  type CatalogSearch,
} from '../studio-catalog-api'
import { WorkflowEditorDialog } from './workflow-editor-dialog'

import './workflow.css'

export function CollaborationPage(props: { workspaceId?: string }) {
  const directory = useStudioDirectory()
  return (
    <WorkflowCatalog
      key={`${directory.session?.sessionId}:${props.workspaceId}`}
      workspaceId={props.workspaceId}
      directory={directory}
    />
  )
}
function WorkflowCatalog(props: {
  workspaceId?: string
  directory: ReturnType<typeof useStudioDirectory>
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const [search, setSearch] = useState<CatalogSearch>({
    page: 1,
    page_size: 12,
    kind: '',
    q: '',
    workspace_id: props.workspaceId,
  })
  const [text, setText] = useState('')
  const [creating, setCreating] = useState(false)
  const [creatingWorkspace, setCreatingWorkspace] = useState(false)
  const [editor, setEditor] = useState<{
    workspaceId: string
    workflowId?: string
    name?: string
  }>()
  const directory = props.directory
  const client = useQueryClient()
  const query = usePrivateAgentQuery(
    ['workflow-catalog', search],
    directory.session,
    Boolean(directory.session),
    (signal) => listWorkflowCatalog(search, signal)
  )
  const page =
    query.data?.kind === 'ready' && !query.isError ? query.data.data : undefined
  const change = (next: Partial<CatalogSearch>) =>
    setSearch((previous) => ({ ...previous, ...next, page: 1 }))
  const refresh = () => {
    void client.invalidateQueries({
      queryKey: [
        'agent-platform',
        'agents',
        directory.session?.userId,
        directory.session?.sessionId,
        'workflow-catalog',
      ],
    })
  }
  return (
    <section className='workflow-studio'>
      <header className='studio-page-heading'>
        <div>
          <h2>{t('Workflows')}</h2>
          <p>
            {t(
              'Your personal projects and team workflows, together in one place.'
            )}
          </p>
        </div>
        <Button onClick={() => setCreating(true)} disabled={!directory.session}>
          <Plus aria-hidden='true' />
          {t('New workflow')}
        </Button>
      </header>
      <div className='studio-catalog-toolbar'>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            change({ q: text.trim() })
          }}
          className='studio-catalog-search'
        >
          <Search aria-hidden='true' />
          <Input
            aria-label={t('Search workflows')}
            placeholder={t('Search workflows')}
            value={text}
            onChange={(event) => {
              setText(event.target.value)
              if (!event.target.value) change({ q: '' })
            }}
          />
          <Button type='submit' variant='ghost'>
            {t('Search')}
          </Button>
        </form>
        <NativeSelect
          aria-label={t('Workspace type')}
          value={search.kind}
          onChange={(event) =>
            change({
              kind: event.target.value as CatalogSearch['kind'],
              workspace_id: undefined,
            })
          }
        >
          <NativeSelectOption value=''>
            {t('Personal and team')}
          </NativeSelectOption>
          <NativeSelectOption value='personal'>
            {t('Personal')}
          </NativeSelectOption>
          <NativeSelectOption value='team'>{t('Team')}</NativeSelectOption>
        </NativeSelect>
        <NativeSelect
          aria-label={t('Filter by workspace')}
          value={search.workspace_id ?? ''}
          onChange={(event) =>
            change({ workspace_id: event.target.value || undefined })
          }
        >
          <NativeSelectOption value=''>
            {t('All workspaces')}
          </NativeSelectOption>
          {directory.workspaces
            .filter(
              (row) =>
                !search.kind || row.personal === (search.kind === 'personal')
            )
            .map((row) => (
              <NativeSelectOption key={row.id} value={row.id}>
                {row.name}
              </NativeSelectOption>
            ))}
        </NativeSelect>
      </div>
      {query.isError && <ErrorState onRetry={() => void query.refetch()} />}
      {!query.isError && !page && <LoadingState />}
      {!query.isError && page && page.items.length === 0 && (
        <EmptyState
          icon={Network}
          title={t('No workflows found')}
          description={t('Create a workflow or adjust your workspace filters.')}
          action={
            <Button variant='outline' onClick={() => setCreating(true)}>
              <Plus aria-hidden='true' />
              {t('New workflow')}
            </Button>
          }
        />
      )}
      {!query.isError && page && page.items.length > 0 && (
        <>
          <div className='studio-workflow-grid'>
            {page.items.map((workflow) => (
              <article className='studio-workflow-card' key={workflow.id}>
                <div className='studio-workflow-card-top'>
                  <div className='studio-workflow-symbol'>
                    <Network aria-hidden='true' />
                  </div>
                  <Badge
                    variant={
                      workflow.published_version_id ? 'secondary' : 'outline'
                    }
                  >
                    {t(workflow.published_version_id ? 'Published' : 'Draft')}
                  </Badge>
                </div>
                <h3>
                  <Button
                    variant='link'
                    className='h-auto justify-start p-0 whitespace-normal text-inherit'
                    type='button'
                    onClick={() =>
                      setEditor({
                        workspaceId: workflow.workspace_id,
                        workflowId: workflow.id,
                        name: workflow.name,
                      })
                    }
                  >
                    {workflow.name}
                  </Button>
                </h3>
                <p className='studio-workflow-description'>
                  {workflow.description ||
                    t(
                      'Connect Agents, tools and knowledge into a repeatable workflow.'
                    )}
                </p>
                <div className='studio-workflow-space'>
                  {workflow.personal ? (
                    <UserRound aria-hidden='true' />
                  ) : (
                    <Users aria-hidden='true' />
                  )}
                  <span className='truncate'>{workflow.workspace_name}</span>
                  <span>{t(workflow.personal ? 'Personal' : 'Team')}</span>
                </div>
                <footer>
                  <span>
                    {t('Updated {{date}}', {
                      date: new Date(workflow.updated_at).toLocaleDateString(
                        locale
                      ),
                    })}
                  </span>
                  <Button
                    variant='ghost'
                    onClick={() =>
                      setEditor({
                        workspaceId: workflow.workspace_id,
                        workflowId: workflow.id,
                        name: workflow.name,
                      })
                    }
                  >
                    {t('Open workflow')}
                    <ArrowUpRight aria-hidden='true' />
                  </Button>
                </footer>
              </article>
            ))}
          </div>
          <div className='studio-catalog-pagination'>
            <span>{t('{{count}} workflows', { count: page.total })}</span>
            <div>
              <Button
                variant='outline'
                disabled={search.page <= 1 || query.isFetching}
                onClick={() =>
                  setSearch((previous) => ({
                    ...previous,
                    page: previous.page - 1,
                  }))
                }
              >
                {t('Previous')}
              </Button>
              <span>
                {formatNumber(search.page, locale)} /{' '}
                {formatNumber(
                  Math.max(1, Math.ceil(page.total / search.page_size)),
                  locale
                )}
              </span>
              <Button
                variant='outline'
                disabled={
                  search.page * search.page_size >= page.total ||
                  query.isFetching
                }
                onClick={() =>
                  setSearch((previous) => ({
                    ...previous,
                    page: previous.page + 1,
                  }))
                }
              >
                {t('Next')}
              </Button>
            </div>
          </div>
        </>
      )}
      <Dialog
        open={creating}
        onOpenChange={setCreating}
        title={t('New workflow')}
        description={t(
          'Choose a workspace for this workflow. Its members and resources will be available in the editor.'
        )}
        footer={
          <Button
            variant='outline'
            onClick={() => {
              setCreating(false)
              setCreatingWorkspace(true)
            }}
          >
            <Plus aria-hidden='true' />
            {t('Create workspace')}
          </Button>
        }
      >
        {directory.query.isError && (
          <ErrorState onRetry={() => void directory.query.refetch()} />
        )}
        {!directory.query.isError && directory.workspaces.length === 0 && (
          <EmptyState
            title={t('Create a workspace first')}
            className='min-h-32'
          />
        )}
        {!directory.query.isError && directory.workspaces.length > 0 && (
          <div className='studio-workspace-options'>
            {directory.workspaces.map((workspace) => (
              <Button
                key={workspace.id}
                variant='outline'
                className='studio-workspace-option'
                disabled={workspace.status !== 'active'}
                onClick={() => {
                  setCreating(false)
                  setEditor({ workspaceId: workspace.id })
                }}
              >
                {workspace.personal ? (
                  <UserRound aria-hidden='true' />
                ) : (
                  <Users aria-hidden='true' />
                )}
                <span className='truncate'>{workspace.name}</span>
                <span className='text-muted-foreground text-xs'>
                  {t(workspace.personal ? 'Personal' : 'Team')}
                </span>
              </Button>
            ))}
          </div>
        )}
      </Dialog>
      <StudioWorkspaceCreate
        open={creatingWorkspace}
        onOpenChange={setCreatingWorkspace}
        hideTrigger
        onCreated={(id) => {
          setCreatingWorkspace(false)
          setEditor({ workspaceId: id })
        }}
      />
      {editor && (
        <WorkflowEditorDialog
          key={`${editor.workspaceId}:${editor.workflowId ?? 'new'}`}
          {...editor}
          onClose={() => {
            setEditor(undefined)
            refresh()
          }}
          onSaved={refresh}
        />
      )}
    </section>
  )
}
