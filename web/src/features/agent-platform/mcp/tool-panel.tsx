import { randomUUID } from '@/lib/random-id'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'

import { callTool, getCall, getTool, setToolPolicy } from './api'
import { CallResult } from './call-history'
import {
  failureMessage,
  isRejectedCall,
  useMCPAction,
  useMCPQuery,
  type MCPScope,
} from './queries'
import {
  parseArguments,
  type Connection,
  type MCPCall,
  type ToolDetail,
} from './schemas'

export function ToolPanel(props: {
  scope: MCPScope
  connection: Connection
  toolId: string
  onChanged: () => void
  onCall: (id?: string) => void
}) {
  const { t } = useTranslation()
  const query = useMCPQuery(
    props.scope,
    ['tool', props.connection.id, props.toolId, props.connection.revision],
    (signal) =>
      getTool(
        props.scope.workspaceId,
        props.connection.id,
        props.toolId,
        signal
      ),
    true,
    false,
    true
  )
  const [loaded, setLoaded] = useState<ToolDetail>()
  useEffect(() => {
    if (query.data) setLoaded(query.data)
  }, [query.data])
  const detail = query.data ?? loaded
  if (query.denied) return null
  if (!detail) {
    return query.isError ? (
      <ErrorState
        title={t('Unable to load tool')}
        onRetry={() => void query.refetch()}
      />
    ) : (
      <LoadingState />
    )
  }
  return (
    <>
      {query.isError && (
        <ErrorState
          className='min-h-0'
          title={t('Unable to load tool')}
          onRetry={() => void query.refetch()}
        />
      )}
      <ToolControls
        scope={{ ...props.scope, enabled: props.scope.enabled && query.live }}
        connection={props.connection}
        tool={detail}
        onChanged={() => {
          void query.refetch()
          props.onChanged()
        }}
        onCall={props.onCall}
      />
    </>
  )
}
function ToolControls(props: {
  scope: MCPScope
  connection: Connection
  tool: ToolDetail
  onChanged: () => void
  onCall: (id?: string) => void
}) {
  const { t } = useTranslation()
  const action = useMCPAction(props.scope)
  const [argumentsText, setArgumentsText] = useState('{}')
  const [invalid, setInvalid] = useState(false)
  const [review, setReview] = useState<{
    tool: ToolDetail
    connection: Connection
  }>()
  const [acknowledged, setAcknowledged] = useState(false)
  const [confirmation, setConfirmation] = useState<{
    connection: Connection
    tool: ToolDetail
    arguments: Record<string, unknown>
  }>()
  const submitted = useRef(false)
  const [attempted, setAttempted] = useState(false)
  const [call, setCall] = useState<MCPCall>()
  const [uncertain, setUncertain] = useState(false)
  const receipt = useMCPQuery(
    props.scope,
    ['call', props.connection.id, call?.id ?? ''],
    (signal) =>
      getCall(
        props.scope.workspaceId,
        props.connection.id,
        call?.id ?? '',
        signal
      ),
    Boolean(call),
    (data) => ((data?.status ?? call?.status) === 'running' ? 2000 : false)
  )
  const latestCall = receipt.data ?? call
  const canCall =
    props.scope.enabled &&
    !action.busy &&
    props.connection.status === 'active' &&
    props.tool.present &&
    props.tool.enabled &&
    props.tool.risk_level === 'read_only' &&
    props.tool.approval_policy === 'always'
  const currentConfirmation =
    confirmation &&
    confirmation.connection.revision === props.connection.revision &&
    confirmation.tool.revision === props.tool.revision &&
    confirmation.tool.schema_hash === props.tool.schema_hash
  const changePolicy = async (
    enabled: boolean,
    risk: 'read_only' | 'unknown'
  ) => {
    const result = await action.execute((signal) =>
      setToolPolicy(
        props.scope.workspaceId,
        props.connection.id,
        props.tool,
        enabled,
        risk,
        props.scope.session,
        signal
      )
    )
    if (result.kind === 'success') setReview(undefined)
    props.onChanged()
  }
  const submit = async () => {
    if (
      !confirmation ||
      !currentConfirmation ||
      !canCall ||
      submitted.current
    ) {
      return
    }
    submitted.current = true
    setAttempted(true)
    const intent = confirmation
    setConfirmation(undefined)
    const result = await action.execute((signal) =>
      callTool(
        props.scope.workspaceId,
        intent.connection,
        intent.tool,
        intent.arguments,
        randomUUID(),
        props.scope.session,
        signal
      )
    )
    if (result.kind === 'success') {
      setArgumentsText('')
      setCall(result.data)
      props.onCall(result.data.id)
    } else if (result.kind === 'ignored' || isRejectedCall(result.failure)) {
      submitted.current = false
      setAttempted(false)
      if (result.kind === 'failure') props.onChanged()
    } else {
      setArgumentsText('')
      setUncertain(true)
      props.onCall()
    }
  }
  return (
    <section className='mcp-tool-detail' aria-label={t('Tool details')}>
      <div className='mcp-section-heading'>
        <div className='min-w-0'>
          <h3 className='break-words'>{props.tool.title || props.tool.name}</h3>
          <p className='break-words'>{props.tool.name}</p>
        </div>
        <span className='mcp-status'>
          {t(props.tool.enabled ? 'Enabled' : 'Disabled')}
        </span>
      </div>
      <p className='text-sm [overflow-wrap:anywhere] whitespace-pre-wrap'>
        {props.tool.description}
      </p>
      {!props.tool.present && (
        <p role='alert'>
          {t('This tool is no longer present in the latest server catalog.')}
        </p>
      )}
      <details>
        <summary>{t('Input schema')}</summary>
        <pre className='mcp-json'>
          {JSON.stringify(props.tool.input_schema, null, 2)}
        </pre>
      </details>
      {props.tool.output_schema && (
        <details>
          <summary>{t('Output schema')}</summary>
          <pre className='mcp-json'>
            {JSON.stringify(props.tool.output_schema, null, 2)}
          </pre>
        </details>
      )}
      <div className='mcp-policy'>
        <h4>{t('Administrator review')}</h4>
        <p>
          {t(
            'Server annotations are descriptive only. An administrator must verify that this tool is read-only before enabling it.'
          )}
        </p>
        <div className='flex flex-wrap gap-2'>
          <Button
            variant='outline'
            disabled={
              !props.scope.enabled || action.busy || !props.tool.present
            }
            onClick={() => {
              setAcknowledged(false)
              setReview({ tool: props.tool, connection: props.connection })
            }}
          >
            {t('Approve read-only tool')}
          </Button>
          {props.tool.enabled && (
            <Button
              variant='outline'
              disabled={!props.scope.enabled || action.busy}
              onClick={() => void changePolicy(false, 'unknown')}
            >
              {t('Disable and reset review')}
            </Button>
          )}
        </div>
      </div>
      <Field>
        <FieldLabel htmlFor={`mcp-arguments-${props.tool.id}`}>
          {t('Call arguments (JSON object)')}
        </FieldLabel>
        <Textarea
          id={`mcp-arguments-${props.tool.id}`}
          className='min-h-36 font-mono text-sm'
          value={argumentsText}
          autoComplete='off'
          spellCheck={false}
          disabled={!canCall || attempted}
          onChange={(event) => {
            setArgumentsText(event.target.value)
            setInvalid(false)
          }}
        />
        {invalid && (
          <p role='alert' className='text-destructive text-sm'>
            {t('Enter a valid JSON object of up to 16 KiB.')}
          </p>
        )}
      </Field>
      <p className='text-muted-foreground text-xs'>
        {t('Call arguments support up to 16 KiB of UTF-8 JSON.')}
      </p>
      <p className='text-muted-foreground text-xs'>
        {t(
          'Arguments are held only in this page until submission. Each call requires your explicit confirmation.'
        )}
      </p>
      <Button
        disabled={!canCall || attempted}
        onClick={() => {
          try {
            setConfirmation({
              connection: props.connection,
              tool: props.tool,
              arguments: parseArguments(argumentsText),
            })
          } catch {
            setInvalid(true)
          }
        }}
      >
        {t('Review call')}
      </Button>
      {!canCall && !action.busy && (
        <p className='text-muted-foreground text-sm'>
          {t(
            'Enable the connection and approve this tool as read-only before calling it.'
          )}
        </p>
      )}
      {action.error && !uncertain && (
        <p role='alert' className='text-destructive text-sm'>
          {t(failureMessage(action.error))}
        </p>
      )}
      {uncertain && (
        <div role='alert' className='mcp-notice'>
          <p>
            {t(
              'Submission was not confirmed. Check call history to recover the outcome. This request will not be sent again.'
            )}
          </p>
          <Button variant='outline' onClick={() => props.onCall()}>
            {t('Refresh history')}
          </Button>
        </div>
      )}
      {latestCall && <CallResult call={latestCall} />}
      {attempted &&
        latestCall &&
        ['succeeded', 'failed'].includes(latestCall.status) && (
          <Button
            variant='outline'
            disabled={!props.scope.enabled || action.busy || receipt.isError}
            onClick={() => {
              submitted.current = false
              setAttempted(false)
              setCall(undefined)
              setArgumentsText('{}')
            }}
          >
            {t('Prepare a new call')}
          </Button>
        )}
      <ConfirmDialog
        open={Boolean(review)}
        onOpenChange={(open) => {
          if (!open && !action.busy) setReview(undefined)
        }}
        title={t('Approve this tool as read-only?')}
        desc={t(
          'Only approve after reviewing the server and tool behavior. Remote annotations do not establish permission.'
        )}
        confirmText={t('Approve and enable')}
        disabled={
          !props.scope.enabled ||
          !acknowledged ||
          review?.tool.revision !== props.tool.revision ||
          review?.connection.revision !== props.connection.revision
        }
        isLoading={action.busy}
        handleConfirm={() => {
          if (
            acknowledged &&
            review?.tool.revision === props.tool.revision &&
            review.connection.revision === props.connection.revision
          ) {
            void changePolicy(true, 'read_only')
          }
        }}
      >
        <p className='font-medium break-words'>{review?.tool.name}</p>
        <p className='text-muted-foreground text-sm break-all'>
          {review?.connection.endpoint_url}
        </p>
        <label className='flex items-start gap-3 text-sm'>
          <Checkbox
            checked={acknowledged}
            onCheckedChange={(checked) => setAcknowledged(checked === true)}
            disabled={!props.scope.enabled || action.busy}
          />
          {t(
            'I have verified that this tool only reads data and does not change remote state.'
          )}
        </label>
      </ConfirmDialog>
      <ConfirmDialog
        open={Boolean(confirmation)}
        onOpenChange={(open) => {
          if (!open) setConfirmation(undefined)
        }}
        title={t('Confirm MCP call')}
        desc={t(
          'Review the exact tool, destination and arguments. This sends one request to the remote server.'
        )}
        confirmText={t('Confirm and call once')}
        disabled={!canCall || !currentConfirmation || attempted}
        isLoading={action.busy}
        handleConfirm={() => void submit()}
      >
        {confirmation && (
          <div className='space-y-3'>
            <strong className='block break-words'>
              {confirmation.tool.name}
            </strong>
            <p className='text-sm break-all'>
              {confirmation.connection.endpoint_url}
            </p>
            <p className='text-muted-foreground text-xs'>
              {t(
                'Connection revision {{connection}} · Tool revision {{tool}}',
                {
                  connection: confirmation.connection.revision,
                  tool: confirmation.tool.revision,
                }
              )}
            </p>
            <pre className='mcp-json'>
              {JSON.stringify(confirmation.arguments, null, 2)}
            </pre>
            {!currentConfirmation && (
              <p role='alert'>
                {t(
                  'The connection or tool changed. Close this dialog and review the current version.'
                )}
              </p>
            )}
          </div>
        )}
      </ConfirmDialog>
    </section>
  )
}
