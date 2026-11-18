import { Link } from '@tanstack/react-router'
import { ArrowUpRight, Plug, Plus, RefreshCw } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'

import { useAgentPageContext } from '../agents/queries'
import type { WorkspaceWriteSession } from '../lib/workspace-write-transport'
import { useAgentPlatformCapabilities } from '../queries'
import { listConnections } from './api'
import { ConnectionDetail } from './connection-detail'
import { ConnectionEditor } from './connection-editor'
import { useMCPQuery } from './queries'
import { statusLabels, type Connection } from './schemas'
import { MCPWorkspacePicker } from './workspace-picker'

import './mcp.css'

export function MCPPage(props: { workspaceId?: string }) {
  if (!props.workspaceId) return <MCPWorkspacePicker />
  return (
    <ScopedMCPPage key={props.workspaceId} workspaceId={props.workspaceId} />
  )
}

function ScopedMCPPage(props: { workspaceId: string }) {
  const context = useAgentPageContext(props.workspaceId)
  return (
    <MCPWorkspace
      key={`${context.session?.userId}:${context.session?.sessionId}`}
      context={context}
      workspaceId={props.workspaceId}
    />
  )
}

function MCPWorkspace(props: {
  workspaceId: string
  context: ReturnType<typeof useAgentPageContext>
}) {
  const { t } = useTranslation()
  const capability = useAgentPlatformCapabilities()
  const context = props.context
  const [lost, setLost] = useState(false)
  const onDenied = useCallback(() => setLost(true), [])
  const current = context.detail
  let reason = ''
  if (context.denied || lost) {
    reason = 'MCP access is unavailable for this workspace.'
  } else if (capability.data?.mcp_enabled === false) {
    reason = 'MCP is not enabled on this installation.'
  } else if (current?.personal) {
    reason = 'MCP connections are available in team workspaces only.'
  } else if (
    current &&
    (current.current_role !== 'admin' ||
      !current.effective_permissions.includes('mcp:manage'))
  ) {
    reason =
      'Only workspace administrators can manage MCP connections and view call history.'
  } else if (current?.status !== 'active' && current) {
    reason = 'This workspace is suspended. MCP management is unavailable.'
  }
  const enabled =
    !reason &&
    context.verified &&
    capability.isSuccess &&
    capability.fetchStatus === 'idle' &&
    capability.data.mcp_enabled === true
  return (
    <section className='mcp-page'>
      <header className='mcp-heading'>
        <div>
          <span className='mcp-eyebrow'>
            {current?.name ?? t('Team workspace')}
          </span>
          <h1>{t('MCP connections')}</h1>
          <p>{t('Connect services, review tools and confirm each call.')}</p>
        </div>
        <Button variant='outline' render={<Link to='/agent-platform/mcp' />}>
          {t('Change workspace')}
        </Button>
      </header>
      {reason ? (
        <EmptyState
          icon={Plug}
          title={t('MCP unavailable')}
          description={t(reason)}
        />
      ) : (
        <>
          <p className='mcp-notice'>
            {t(
              'Manual calls only. Agent and workflow execution are not connected.'
            )}
          </p>
          {(context.query.data?.kind === 'error' || capability.isError) && (
            <ErrorState
              className='min-h-0'
              title={t('Unable to verify workspace access')}
              description={t(
                'Editing is paused until the connection recovers. Your unsaved changes are kept on this page.'
              )}
              onRetry={() => {
                void context.query.refetch()
                void capability.refetch()
              }}
            />
          )}
          {context.session && (
            <ConnectionWorkspace
              workspaceId={props.workspaceId}
              session={context.session}
              enabled={enabled}
              onDenied={onDenied}
            />
          )}
        </>
      )}
    </section>
  )
}

function ConnectionWorkspace(props: {
  workspaceId: string
  session: WorkspaceWriteSession
  enabled: boolean
  onDenied: () => void
}) {
  const { t } = useTranslation()
  const [after, setAfter] = useState('')
  const [selected, setSelected] = useState('')
  const [editor, setEditor] = useState<{ connection?: Connection }>()
  const connections = useMCPQuery(props, ['connections', after], (signal) =>
    listConnections(props.workspaceId, after, signal)
  )
  const scope = { ...props, enabled: props.enabled && connections.live }
  const refresh = () => {
    void connections.refetch()
  }
  if (connections.denied) return null
  return (
    <>
      <div className='mcp-toolbar'>
        <h2>{t('Connections')}</h2>
        <div className='flex flex-wrap gap-2'>
          <Button
            variant='ghost'
            aria-label={t('Refresh connections')}
            disabled={!props.enabled || connections.isFetching}
            onClick={refresh}
          >
            <RefreshCw size={16} aria-hidden='true' />
            {t('Refresh')}
          </Button>
          <Button disabled={!scope.enabled} onClick={() => setEditor({})}>
            <Plus size={16} aria-hidden='true' />
            {t('Add connection')}
          </Button>
        </div>
      </div>
      {connections.isError && (
        <ErrorState
          className='min-h-0'
          title={t('Unable to load connections')}
          description={t(
            'Editing is paused until the connection recovers. Your unsaved changes are kept on this page.'
          )}
          onRetry={refresh}
        />
      )}
      {!connections.data && !connections.isError && <LoadingState />}
      {connections.data && (
        <div className='mcp-workspace'>
          <aside className='mcp-connections' aria-label={t('Connections')}>
            {connections.data.items.length === 0 && (
              <EmptyState
                className='min-h-48'
                icon={Plug}
                title={t('No connections yet')}
                description={t(
                  'Add a remote MCP server to discover its tools.'
                )}
              />
            )}
            {connections.data.items.map((connection) => (
              <Button
                variant='ghost'
                key={connection.id}
                className='mcp-connection-row'
                aria-pressed={selected === connection.id}
                onClick={() => setSelected(connection.id)}
              >
                <span className='flex min-w-0 items-center gap-2'>
                  <Plug size={16} aria-hidden='true' />
                  <strong className='truncate'>{connection.name}</strong>
                </span>
                <small className='truncate'>{connection.endpoint_url}</small>
                <span className={`mcp-status is-${connection.status}`}>
                  {t(statusLabels[connection.status])}
                </span>
              </Button>
            ))}
            {(after || connections.data.next_after_id) && (
              <div className='flex gap-2 p-3'>
                <Button
                  variant='ghost'
                  disabled={!after || connections.isFetching}
                  onClick={() => setAfter('')}
                >
                  {t('First page')}
                </Button>
                <Button
                  variant='ghost'
                  disabled={
                    !connections.data.next_after_id || connections.isFetching
                  }
                  onClick={() =>
                    setAfter(connections.data?.next_after_id ?? '')
                  }
                >
                  {t('Next')}
                </Button>
              </div>
            )}
          </aside>
          <div className='mcp-main'>
            {selected ? (
              <ConnectionDetail
                key={selected}
                scope={scope}
                id={selected}
                onEdit={(connection) => setEditor({ connection })}
                onChanged={refresh}
              />
            ) : (
              <EmptyState
                icon={ArrowUpRight}
                title={t('Choose a connection')}
                description={t(
                  'Its tool catalog and call history will appear here.'
                )}
              />
            )}
          </div>
        </div>
      )}
      {editor && (
        <ConnectionEditor
          scope={scope}
          connection={editor.connection}
          onClose={() => setEditor(undefined)}
          onSaved={(connection) => {
            setSelected(connection.id)
            setEditor(undefined)
            refresh()
          }}
        />
      )}
    </>
  )
}
