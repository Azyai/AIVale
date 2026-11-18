import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber, formatTimestampToDate } from '@/lib/format'

import { getCall, listCalls } from './api'
import { useMCPQuery, type MCPScope } from './queries'
import { statusLabels, type MCPCall } from './schemas'

export function CallResult(props: { call: MCPCall }) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const call = props.call
  return (
    <section className='mcp-result' aria-label={t('Call result')}>
      <div className='flex flex-wrap items-center gap-3'>
        <strong>{call.tool_name}</strong>
        <span className={`mcp-status is-${call.status}`}>
          {t(statusLabels[call.status])}
        </span>
        <span className='text-muted-foreground text-xs'>#{call.id}</span>
      </div>
      <p className='text-muted-foreground text-xs'>
        {formatTimestampToDate(call.created_at / 1000)}
        {call.duration_ms !== null &&
          ` · ${formatNumber(call.duration_ms, locale)} ms`}
      </p>
      {call.status === 'unknown' && (
        <p role='alert'>
          {t(
            'The server may have completed this call. Do not repeat it automatically. Check the remote system before starting a new call.'
          )}
        </p>
      )}
      {call.error_code && (
        <p className='text-destructive text-sm'>{call.error_code}</p>
      )}
      {call.result && (
        <>
          <div className='flex items-center justify-between'>
            <h4>{t(call.status === 'failed' ? 'Error output' : 'Result')}</h4>
            <CopyButton value={call.result.text} />
          </div>
          <pre className='mcp-json'>
            {call.result.text || t('Empty output')}
          </pre>
          {call.result.structured_content && (
            <details>
              <summary>{t('Structured result')}</summary>
              <pre className='mcp-json'>
                {JSON.stringify(call.result.structured_content, null, 2)}
              </pre>
            </details>
          )}
        </>
      )}
    </section>
  )
}
export function CallHistory(props: {
  scope: MCPScope
  connectionId: string
  refreshKey: number
  selectedId?: string
}) {
  const { t } = useTranslation()
  const [after, setAfter] = useState('')
  const [selected, setSelected] = useState(props.selectedId ?? '')
  const query = useMCPQuery(
    props.scope,
    ['calls', props.connectionId, after, props.refreshKey],
    (signal) =>
      listCalls(props.scope.workspaceId, props.connectionId, after, signal),
    true,
    (data) =>
      data?.items.some((call) => call.status === 'running') ? 5000 : false
  )
  const detail = useMCPQuery(
    props.scope,
    ['call', props.connectionId, selected],
    (signal) =>
      getCall(props.scope.workspaceId, props.connectionId, selected, signal),
    Boolean(selected),
    (data) => (data?.status === 'running' ? 2000 : false)
  )
  if (query.denied || detail.denied) return null
  return (
    <section className='mcp-history' aria-label={t('MCP call history')}>
      <div className='mcp-section-heading'>
        <div>
          <h3>{t('Call history')}</h3>
          <p>
            {t(
              'Actual server receipts. Original arguments are not stored in this history.'
            )}
          </p>
        </div>
        <Button
          variant='outline'
          disabled={!props.scope.enabled || query.isFetching}
          onClick={() => {
            void query.refetch()
            if (selected) void detail.refetch()
          }}
        >
          {t('Refresh history')}
        </Button>
      </div>
      {query.isError && (
        <ErrorState
          className='min-h-0'
          title={t('Unable to load call history')}
          onRetry={() => void query.refetch()}
        />
      )}
      {!query.data && !query.isError && <LoadingState />}
      {query.data?.items.length === 0 && (
        <EmptyState
          title={t('No calls yet')}
          description={t(
            'Choose a reviewed tool and confirm its arguments to make your first call.'
          )}
        />
      )}
      <div className='mcp-call-list'>
        {query.data?.items.map((call) => (
          <Button
            key={call.id}
            variant='ghost'
            className='mcp-call-row'
            aria-pressed={selected === call.id}
            onClick={() => setSelected(call.id)}
          >
            <span className='min-w-0 text-left'>
              <strong className='block truncate'>{call.tool_name}</strong>
              <small>
                #{call.id} · {formatTimestampToDate(call.created_at / 1000)}
              </small>
            </span>
            <span className={`mcp-status is-${call.status}`}>
              {t(statusLabels[call.status])}
            </span>
          </Button>
        ))}
      </div>
      <div className='flex gap-2'>
        <Button
          variant='ghost'
          disabled={!after || query.isFetching}
          onClick={() => setAfter('')}
        >
          {t('First page')}
        </Button>
        <Button
          variant='ghost'
          disabled={!query.data?.next_after_id || query.isFetching}
          onClick={() => setAfter(query.data?.next_after_id ?? '')}
        >
          {t('Next')}
        </Button>
      </div>
      {selected && detail.isError && (
        <ErrorState
          className='min-h-0'
          title={t('Unable to load call result')}
          onRetry={() => void detail.refetch()}
        />
      )}
      {detail.data && !detail.isError && <CallResult call={detail.data} />}
    </section>
  )
}
