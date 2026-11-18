import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'

import { connectionAction, getConnection, listTools } from './api'
import { CallHistory } from './call-history'
import {
  failureMessage,
  useMCPAction,
  useMCPQuery,
  type MCPScope,
} from './queries'
import { statusLabels, type Connection } from './schemas'
import { ToolPanel } from './tool-panel'

export function ConnectionDetail(props: {
  scope: MCPScope
  id: string
  onEdit: (connection: Connection) => void
  onChanged: () => void
}) {
  const { t } = useTranslation()
  const [toolId, setToolId] = useState('')
  const [after, setAfter] = useState('')
  const [history, setHistory] = useState({ revision: 0, selected: '' })
  const [notice, setNotice] = useState('')
  const query = useMCPQuery(props.scope, ['connection', props.id], (signal) =>
    getConnection(props.scope.workspaceId, props.id, signal)
  )
  const tools = useMCPQuery(props.scope, ['tools', props.id, after], (signal) =>
    listTools(props.scope.workspaceId, props.id, after, signal)
  )
  const scope = { ...props.scope, enabled: props.scope.enabled && query.live }
  const action = useMCPAction(scope)
  const refresh = () => {
    void query.refetch()
    void tools.refetch()
    props.onChanged()
  }
  const operate = async (
    operation: 'test' | 'discover' | 'enable' | 'disable'
  ) => {
    const current = query.data
    if (!current) return
    setNotice('')
    const result = await action.execute((signal) =>
      connectionAction(
        props.scope.workspaceId,
        current,
        operation,
        props.scope.session,
        signal
      )
    )
    if (result.kind === 'success') {
      setNotice(
        operation === 'discover'
          ? 'Tool catalog updated. Review new or changed tools before enabling them.'
          : 'Connection updated.'
      )
    }
    refresh()
  }
  if (query.denied || tools.denied) return null
  if (!query.data) {
    return query.isError ? (
      <ErrorState title={t('Unable to load connection')} onRetry={refresh} />
    ) : (
      <LoadingState />
    )
  }
  const connection = query.data
  const disabled = !scope.enabled || action.busy
  return (
    <div className='mcp-connection-detail'>
      <header className='mcp-connection-heading'>
        <div className='min-w-0'>
          <span className='mcp-eyebrow'>{t('Remote HTTP connection')}</span>
          <h2>{connection.name}</h2>
          <p className='break-all'>{connection.endpoint_url}</p>
        </div>
        <span className={`mcp-status is-${connection.status}`}>
          {t(statusLabels[connection.status])}
        </span>
      </header>
      <div className='mcp-actions'>
        <Button
          variant='outline'
          disabled={disabled}
          onClick={() => props.onEdit(connection)}
        >
          {t('Edit')}
        </Button>
        <Button
          variant='outline'
          disabled={disabled}
          onClick={() => void operate('test')}
        >
          {t('Test connection')}
        </Button>
        <Button
          variant='outline'
          disabled={disabled}
          onClick={() => void operate('discover')}
        >
          {t('Discover tools')}
        </Button>
        <Button
          variant={connection.status === 'active' ? 'outline' : 'default'}
          disabled={disabled || connection.status === 'archived'}
          onClick={() =>
            void operate(connection.status === 'active' ? 'disable' : 'enable')
          }
        >
          {t(
            connection.status === 'active'
              ? 'Disable connection'
              : 'Enable connection'
          )}
        </Button>
      </div>
      {notice && (
        <p role='status' className='mcp-notice'>
          {t(notice)}
        </p>
      )}
      {connection.last_error_code && (
        <p className='text-destructive text-sm'>{connection.last_error_code}</p>
      )}
      {(query.isError || action.error) && (
        <ErrorState
          className='min-h-0'
          title={t(
            action.error
              ? failureMessage(action.error)
              : 'Unable to load connection'
          )}
          onRetry={refresh}
        />
      )}
      <section aria-label={t('Tool catalog')} className='mcp-tools'>
        <div className='mcp-section-heading'>
          <div>
            <h3>{t('Tool catalog')}</h3>
            <p>
              {t('Discover, review and explicitly enable the tools you trust.')}
            </p>
          </div>
        </div>
        {tools.isError && (
          <ErrorState
            className='min-h-0'
            title={t('Unable to load tool catalog')}
            onRetry={() => void tools.refetch()}
          />
        )}
        {!tools.data && !tools.isError && <LoadingState />}
        {tools.data?.items.length === 0 && (
          <EmptyState
            title={t('No tools discovered')}
            description={t(
              'Run discovery to retrieve the server’s current tool catalog. Nothing is enabled automatically.'
            )}
          />
        )}
        <div className='mcp-tool-list'>
          {tools.data?.items.map((tool) => (
            <Button
              key={tool.id}
              variant='ghost'
              className='mcp-tool-row'
              aria-pressed={toolId === tool.id}
              disabled={!tools.live}
              onClick={() => setToolId(tool.id)}
            >
              <span className='min-w-0 text-left'>
                <strong className='block truncate'>
                  {tool.title || tool.name}
                </strong>
                <small className='line-clamp-2'>{tool.description}</small>
              </span>
              <span className='mcp-status'>
                {t(
                  tool.enabled && tool.risk_level === 'read_only'
                    ? 'Read-only approved'
                    : 'Review required'
                )}
              </span>
            </Button>
          ))}
        </div>
        <div className='flex gap-2'>
          <Button
            variant='ghost'
            disabled={!after || tools.isFetching}
            onClick={() => setAfter('')}
          >
            {t('First page')}
          </Button>
          <Button
            variant='ghost'
            disabled={!tools.data?.next_after_id || tools.isFetching}
            onClick={() => setAfter(tools.data?.next_after_id ?? '')}
          >
            {t('Next')}
          </Button>
        </div>
        {toolId && (
          <ToolPanel
            key={toolId}
            scope={scope}
            connection={connection}
            toolId={toolId}
            onChanged={refresh}
            onCall={(selected) =>
              setHistory((previous) => ({
                revision: previous.revision + 1,
                selected: selected ?? previous.selected,
              }))
            }
          />
        )}
      </section>
      <CallHistory
        key={history.revision}
        scope={scope}
        connectionId={connection.id}
        refreshKey={history.revision}
        selectedId={history.selected}
      />
    </div>
  )
}
