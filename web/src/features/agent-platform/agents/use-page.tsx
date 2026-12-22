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
import { ArrowLeft, Bot, Settings2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'

import { AgentDebugPanel } from '../runs/components/debug-panel'
import { getAgent } from './api'
import { PublicationDialog } from './components/publication-dialog'
import { useAgentPageContext, usePrivateAgentQuery } from './queries'
import type { AgentListSearch } from './schemas'

export function AgentUsePage(props: {
  workspaceId: string
  agentId: string
  returnSearch: AgentListSearch
}) {
  const context = useAgentPageContext(props.workspaceId)
  return (
    <AgentApplication
      key={JSON.stringify([
        context.session?.userId,
        context.session?.sessionId,
        props.workspaceId,
        props.agentId,
      ])}
      {...props}
      context={context}
    />
  )
}

function AgentApplication(props: {
  workspaceId: string
  agentId: string
  returnSearch: AgentListSearch
  context: ReturnType<typeof useAgentPageContext>
}) {
  const { t } = useTranslation()
  const [lost, setLost] = useState(false)
  const context = props.context
  const metadata = usePrivateAgentQuery(
    ['application', props.workspaceId, props.agentId],
    context.session,
    context.verified && !lost,
    (signal) => getAgent(props.workspaceId, props.agentId, signal),
    30_000
  )
  const agent = metadata.data?.kind === 'ready' ? metadata.data.data : undefined
  const verified =
    context.verified &&
    !lost &&
    metadata.isFetchedAfterMount &&
    metadata.fetchStatus === 'idle' &&
    !metadata.isError
  const unavailable =
    context.denied ||
    lost ||
    metadata.data?.kind === 'unavailable' ||
    agent?.status === 'archived'
  const error =
    context.query.isError ||
    context.query.data?.kind === 'error' ||
    metadata.isError ||
    metadata.fetchStatus === 'paused'
  const mayRun =
    context.detail?.status === 'active' &&
    ['admin', 'developer', 'operator'].includes(context.detail.current_role)
  // Keep the input mounted while the page is hidden for workspace revalidation.
  const canTestDraft =
    context.workerEnabled &&
    context.detail?.effective_permissions.includes('agent:write') &&
    mayRun &&
    agent?.status === 'active' &&
    !agent.current_version_id &&
    agent.draft_revision > 1
  return (
    <section className='min-w-0' aria-label={t('Use Agent')}>
      <nav
        aria-label={t('Agent navigation')}
        className='mb-8 flex flex-wrap items-center justify-between gap-3 border-b pb-4'
      >
        <Link
          to='/agent-platform/w/$workspace_id/agents'
          params={{ workspace_id: props.workspaceId }}
          search={props.returnSearch}
          className={buttonVariants({ variant: 'ghost', size: 'sm' })}
        >
          <ArrowLeft aria-hidden='true' className='size-4' />
          {t('Back to Agents')}
        </Link>
        {verified && agent && context.canWrite && !unavailable && (
          <Link
            to='/agent-platform/w/$workspace_id/agents/$agent_id/edit'
            params={{
              workspace_id: props.workspaceId,
              agent_id: props.agentId,
            }}
            search={props.returnSearch}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            <Settings2 aria-hidden='true' className='size-4' />
            {t('Configure Agent')}
          </Link>
        )}
      </nav>
      {verified && agent && context.canWrite && (
        <div className='mb-5 flex justify-end'>
          <Link
            to='/agent-platform/w/$workspace_id/agents/$agent_id/versions'
            params={{
              workspace_id: props.workspaceId,
              agent_id: props.agentId,
            }}
            search={{
              ...props.returnSearch,
              version_page: 1,
              version_page_size: 20,
            }}
            className={buttonVariants({ variant: 'ghost', size: 'sm' })}
          >
            {t('Version history')}
          </Link>
        </div>
      )}
      {unavailable ? (
        <EmptyState
          icon={Bot}
          title={t('Agent access is unavailable')}
          description={t(
            'This workspace or Agent may be unavailable, or your permissions may have changed.'
          )}
        />
      ) : (
        <>
          {!verified &&
            (error ? (
              <ErrorState
                title={t('Unable to load this Agent')}
                onRetry={() => {
                  void context.query.refetch()
                  void metadata.refetch()
                }}
              />
            ) : (
              <LoadingState message={t('Loading Agent…')} />
            ))}
          {agent && context.session && (
            <div
              hidden={!verified}
              inert={!verified}
              className='mx-auto max-w-3xl'
            >
              <header className='mb-8 flex items-start gap-4'>
                <div className='bg-primary/10 text-primary flex size-12 shrink-0 items-center justify-center rounded-xl'>
                  <Bot aria-hidden='true' className='size-6' />
                </div>
                <div className='min-w-0 flex-1'>
                  <h2 className='text-2xl font-semibold tracking-tight text-balance [overflow-wrap:anywhere]'>
                    {agent.name}
                  </h2>
                  <p className='text-muted-foreground mt-2 max-w-prose text-sm leading-7 [overflow-wrap:anywhere]'>
                    {agent.description ||
                      t('Tell this Agent what you need help with.')}
                  </p>
                  <div className='mt-3 flex flex-wrap gap-2'>
                    <Badge variant='secondary'>
                      {t(
                        agent.current_version_id ? 'Published' : 'Not published'
                      )}
                    </Badge>
                    {agent.status === 'disabled' && (
                      <Badge variant='outline'>{t('Disabled')}</Badge>
                    )}
                  </div>
                </div>
              </header>
              {context.canPublish && agent.status === 'active' && (
                <div className='mb-6 flex flex-wrap items-center gap-3'>
                  <PublicationDialog
                    workspaceId={props.workspaceId}
                    agentId={props.agentId}
                    session={context.session}
                    draftRevision={agent.draft_revision}
                    verified={verified}
                    onAccessLost={() => setLost(true)}
                    onPublished={() => void metadata.refetch()}
                    onRevisionConflict={() => void metadata.refetch()}
                  />
                  <p className='text-muted-foreground text-sm'>
                    {t(
                      'Publish when ready to make this Agent available in workspace conversations.'
                    )}
                  </p>
                </div>
              )}
              {canTestDraft && (
                <AgentDebugPanel
                  workspaceId={props.workspaceId}
                  agentId={props.agentId}
                  draftRevision={agent.draft_revision}
                  session={context.session}
                  verified={verified}
                  onAccessLost={() => setLost(true)}
                  onRevisionConflict={() => void metadata.refetch()}
                />
              )}
              {!agent.current_version_id && !canTestDraft && (
                <EmptyState
                  icon={Bot}
                  title={t('This Agent is not published yet')}
                  description={t(
                    'Its creator needs to save and publish a version before you can use it.'
                  )}
                />
              )}
              {agent.status === 'disabled' && (
                <Alert className='mb-5'>
                  <AlertDescription>
                    {t(
                      'This Agent is disabled. Its creator can enable it before you start a task.'
                    )}
                  </AlertDescription>
                </Alert>
              )}
              {!mayRun && (
                <Alert className='mb-5'>
                  <AlertDescription>
                    {t('You do not have permission to run this Agent.')}
                  </AlertDescription>
                </Alert>
              )}
              {agent.current_version_id && (
                <AgentDebugPanel
                  workspaceId={props.workspaceId}
                  agentId={props.agentId}
                  draftRevision={agent.draft_revision}
                  currentVersionId={agent.current_version_id}
                  session={context.session}
                  verified={verified}
                  disabled={
                    agent.status !== 'active' ||
                    context.detail?.status !== 'active' ||
                    !mayRun
                  }
                  publishedOnly
                  presentation='app'
                  onAccessLost={() => setLost(true)}
                />
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
