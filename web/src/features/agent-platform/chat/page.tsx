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
import { Bot, MessagesSquare, Network, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'

import { AgentApiError, listAgents } from '../agents/api'
import { useAgentPageContext, usePrivateAgentQuery } from '../agents/queries'
import type { AgentSummary } from '../agents/schemas'
import { listWorkflows, type Workflow } from '../collaboration/api'
import { DefaultResourceError, installDefaultResources } from '../defaults'
import { AgentWorkspaceReadError } from '../lib/workspace-read-transport'
import type { WorkspaceWriteSession } from '../lib/workspace-write-transport'
import { useStudioDirectory, type StudioWorkspace } from '../studio-catalog-api'
import { AgentConversation } from './agent-conversation'
import { WorkflowConversation } from './workflow-conversation'

import './conversation.css'

type ConversationTarget =
  | { kind: 'agent'; workspaceId: string; item: AgentSummary }
  | { kind: 'workflow'; workspaceId: string; item: Workflow }

function targetKey(target: ConversationTarget) {
  return `${target.workspaceId}:${target.kind}:${target.item.id}`
}

export function StudioChatPage() {
  const { t } = useTranslation()
  const directory = useStudioDirectory()
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState(false)
  const activeWorkspaces = (
    directory.query.data?.kind === 'ready' ? directory.query.data.data : []
  ).filter((item) => item.status === 'active')
  const workspaceIds = activeWorkspaces.map((item) => item.id)
  const query = usePrivateAgentQuery(
    ['conversation-targets', workspaceIds.join(',')],
    directory.session,
    directory.query.data?.kind === 'ready' && !directory.query.isError,
    async (signal) => {
      const groups = await Promise.all(
        workspaceIds.map(async (workspaceId) => {
          try {
            const [first, workflows] = await Promise.all([
              listAgents(
                workspaceId,
                {
                  page: 1,
                  page_size: 100,
                  sort: 'created_at:desc,id:desc',
                  status: 'active',
                  q: '',
                  tag: '',
                },
                signal
              ),
              listWorkflows(workspaceId, signal),
            ])
            const agents = [...first.items]
            for (
              let page = 2;
              agents.length < first.total && page <= 100;
              page++
            ) {
              const next = await listAgents(
                workspaceId,
                {
                  page,
                  page_size: 100,
                  sort: 'created_at:desc,id:desc',
                  status: 'active',
                  q: '',
                  tag: '',
                },
                signal
              )
              agents.push(...next.items)
              if (!next.items.length) break
            }
            return [
              ...agents
                .filter((item) => !!item.current_version_id)
                .map(
                  (item): ConversationTarget => ({
                    kind: 'agent',
                    workspaceId,
                    item,
                  })
                ),
              ...workflows
                .filter((item) => !!item.published_version_id)
                .map(
                  (item): ConversationTarget => ({
                    kind: 'workflow',
                    workspaceId,
                    item,
                  })
                ),
            ]
          } catch (error) {
            if (
              (error instanceof AgentApiError ||
                error instanceof AgentWorkspaceReadError) &&
              [403, 404].includes(error.status ?? 0)
            ) {
              return null
            }
            throw error
          }
        })
      )
      return {
        targets: groups.flatMap((group) => group ?? []),
        skipped: groups.some((group) => group === null),
      }
    }
  )
  const targets = query.data?.kind === 'ready' ? query.data.data.targets : []
  const skipped = query.data?.kind === 'ready' && query.data.data.skipped
  const current =
    targets.find((item) => targetKey(item) === selected) ?? targets[0]
  const refreshFailed = directory.query.isError || query.isError

  if (refreshFailed && !current) {
    return (
      <ErrorState
        onRetry={() => {
          void directory.query.refetch()
          void query.refetch()
        }}
      />
    )
  }
  if (directory.query.isLoading || query.isLoading) return <LoadingState />
  if (!current) {
    return (
      <section className='studio-chat-page studio-chat-empty'>
        {skipped && (
          <p
            role='status'
            className='text-muted-foreground text-center text-sm'
          >
            {t('Some resources are unavailable because access has changed.')}
          </p>
        )}
        <EmptyState
          icon={MessagesSquare}
          title={t('What would you like to get done?')}
          description={t(
            'Published Agents and workflows will appear here when they are ready to use.'
          )}
        />
        <div className='mt-5 flex flex-wrap justify-center gap-3'>
          <DefaultResourceAction
            session={directory.session}
            workspaces={activeWorkspaces}
            disabled={busy}
            onInstalled={() => {
              void directory.query.refetch()
              void query.refetch()
            }}
          />
          <Button
            variant='outline'
            render={<Link to='/agent-platform/agents' />}
          >
            <Bot aria-hidden='true' />
            {t('Manage Agents')}
          </Button>
          <Button
            variant='outline'
            render={<Link to='/agent-platform/collaboration' />}
          >
            <Network aria-hidden='true' />
            {t('Manage workflows')}
          </Button>
        </div>
      </section>
    )
  }
  const targetLabel = (target: ConversationTarget) => {
    const duplicate = targets.some(
      (item) => item !== target && item.item.name === target.item.name
    )
    const workspace = activeWorkspaces.find(
      (item) => item.id === target.workspaceId
    )
    return duplicate && workspace
      ? `${target.item.name}（${workspace.name}）`
      : target.item.name
  }
  const selector = (
    <div className='studio-chat-target'>
      <Bot aria-hidden='true' className='size-4' />
      <label htmlFor='conversation-target' className='sr-only'>
        {t('Choose an Agent or workflow')}
      </label>
      <NativeSelect
        id='conversation-target'
        disabled={busy}
        value={targetKey(current)}
        onChange={(event) => setSelected(event.target.value)}
        aria-label={t('Choose an Agent or workflow')}
      >
        <optgroup label={t('Agents')}>
          {targets
            .filter((item) => item.kind === 'agent')
            .map((item) => (
              <NativeSelectOption key={targetKey(item)} value={targetKey(item)}>
                {targetLabel(item)}
              </NativeSelectOption>
            ))}
        </optgroup>
        <optgroup label={t('Workflows')}>
          {targets
            .filter((item) => item.kind === 'workflow')
            .map((item) => (
              <NativeSelectOption key={targetKey(item)} value={targetKey(item)}>
                {targetLabel(item)}
              </NativeSelectOption>
            ))}
        </optgroup>
      </NativeSelect>
    </div>
  )
  return (
    <section className='studio-chat-page'>
      {skipped && (
        <p role='status' className='text-muted-foreground mb-2 text-sm'>
          {t('Some resources are unavailable because access has changed.')}
        </p>
      )}
      {refreshFailed && (
        <ErrorState
          onRetry={() => {
            void directory.query.refetch()
            void query.refetch()
          }}
        />
      )}
      <div hidden={refreshFailed} inert={refreshFailed || undefined}>
        <TargetConversation
          key={`${directory.session?.sessionId}:${targetKey(current)}`}
          target={current}
          selector={selector}
          defaultAction={
            <DefaultResourceAction
              session={directory.session}
              workspaces={activeWorkspaces}
              disabled={busy}
              onInstalled={() => {
                void directory.query.refetch()
                void query.refetch()
              }}
            />
          }
          onBusyChange={setBusy}
        />
      </div>
    </section>
  )
}

function TargetConversation(props: {
  target: ConversationTarget
  selector: ReactNode
  defaultAction: ReactNode
  onBusyChange: (busy: boolean) => void
}) {
  const { t } = useTranslation()
  const context = useAgentPageContext(props.target.workspaceId)
  const [lost, setLost] = useState(false)
  if (lost || context.denied) {
    return <EmptyState title={t('Workspace access is unavailable')} />
  }
  if (context.query.isError && !context.detail) {
    return <ErrorState onRetry={() => void context.query.refetch()} />
  }
  if (!context.session || (!context.verified && !context.detail)) {
    return <LoadingState />
  }
  const mayRun =
    context.detail?.status === 'active' &&
    ['admin', 'developer', 'operator'].includes(context.detail.current_role)
  const conversation =
    props.target.kind === 'agent' ? (
      <AgentConversation
        workspaceId={props.target.workspaceId}
        agent={props.target.item}
        session={context.session}
        verified={context.verified && mayRun}
        targetSelector={props.selector}
        defaultAction={props.defaultAction}
        onBusyChange={props.onBusyChange}
        onAccessLost={() => setLost(true)}
      />
    ) : (
      <WorkflowConversation
        workspaceId={props.target.workspaceId}
        workflow={props.target.item}
        session={context.session}
        verified={context.canWrite}
        targetSelector={props.selector}
        defaultAction={props.defaultAction}
        onBusyChange={props.onBusyChange}
        onAccessLost={() => setLost(true)}
      />
    )
  return (
    <>
      {context.query.isError && (
        <ErrorState onRetry={() => void context.query.refetch()} />
      )}
      <div
        hidden={context.query.isError}
        inert={context.query.isError || undefined}
      >
        {conversation}
      </div>
    </>
  )
}

function DefaultResourceAction(props: {
  session: WorkspaceWriteSession | undefined
  workspaces: StudioWorkspace[]
  disabled: boolean
  onInstalled: () => void
}) {
  const { t } = useTranslation()
  const [installing, setInstalling] = useState(false)
  const attempt = useRef<AbortController | null>(null)
  useEffect(() => () => attempt.current?.abort(), [])
  async function install() {
    if (!props.session || attempt.current) return
    const controller = new AbortController()
    attempt.current = controller
    setInstalling(true)
    try {
      await installDefaultResources(
        props.session,
        props.workspaces,
        controller.signal
      )
      if (controller.signal.aborted) return
      toast.success(t('Default Agents and workflows are ready.'))
      props.onInstalled()
    } catch (error) {
      if (controller.signal.aborted) return
      let message =
        'Unable to create default resources. Check your permissions and try again.'
      if (error instanceof DefaultResourceError) {
        if (error.reason === 'no-workspace') {
          message =
            'A team workspace with permission to create and publish Agents is required.'
        }
        if (error.reason === 'model-unavailable') {
          message =
            'The deepseek-flash model is unavailable. Configure it before creating defaults.'
        }
        if (error.reason === 'conflict') {
          message =
            'A resource with the same name already exists. Review it before creating defaults.'
        }
      }
      toast.error(t(message))
    } finally {
      if (!controller.signal.aborted) {
        attempt.current = null
        setInstalling(false)
      }
    }
  }
  return (
    <Button
      type='button'
      variant='outline'
      size='sm'
      disabled={props.disabled || installing || !props.session}
      onClick={() => void install()}
    >
      <Sparkles aria-hidden='true' />
      {t(installing ? 'Creating defaults…' : 'Create defaults')}
    </Button>
  )
}
