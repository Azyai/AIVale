import { Link } from '@tanstack/react-router'
import { Check, Circle, LoaderCircle } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import { Markdown } from '@/components/ui/markdown'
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
import { WalletBillingNote } from '@/features/agent-platform/components/wallet-billing-note'
import { toIntlLocale } from '@/i18n/languages'
import { formatQuotaWithCurrency } from '@/lib/currency'

import type { AgentSummary } from '../agents/schemas'
import type { WorkspaceWriteSession } from '../lib/workspace-write-transport'
import { RunActivity } from '../runs/components/run-activity'
import { RunCancellation } from '../runs/components/run-cancellation'
import { RunStatusBadge } from '../runs/components/run-status'
import { useRunAdmission } from '../runs/hooks/use-run-admission'
import {
  isTerminalRun,
  useRunObservation,
} from '../runs/hooks/use-run-observation'
import {
  ConversationComposer,
  ConversationQuestion,
  ConversationSurface,
} from './conversation-surface'

type Turn = { id: string; question: string }
export function AgentConversation(props: {
  workspaceId: string
  agent: AgentSummary
  session: WorkspaceWriteSession
  verified: boolean
  onAccessLost: () => void
  onBusyChange: (busy: boolean) => void
  targetSelector: ReactNode
  defaultAction?: ReactNode
}) {
  const { t } = useTranslation()
  const [turns, setTurns] = useState<Turn[]>([])
  const [active, setActive] = useState('')
  const [selected, setSelected] = useState('')
  const [processRequest, setProcessRequest] = useState(0)
  const [target, setTarget] = useState<HTMLDivElement | null>(null)
  const admission = useRunAdmission({
    workspaceId: props.workspaceId,
    agentId: props.agent.id,
    currentVersionId: props.agent.current_version_id,
    draftRevision: 1,
    session: props.session,
    verified: props.verified,
    disabled: !!active,
    publishedOnly: true,
    onAccessLost: props.onAccessLost,
    onAccepted: (receipt) => {
      const question = admission.form.getValues('input')
      setTurns((previous) => [...previous, { id: receipt.id, question }])
      setActive(receipt.id)
      setSelected(receipt.id)
      admission.form.setValue('input', '')
    },
  })
  const busy = admission.busy || admission.unresolved || !!active
  const onBusyChange = props.onBusyChange
  useEffect(() => {
    onBusyChange(busy)
  }, [busy, onBusyChange])
  useEffect(() => () => onBusyChange(false), [onBusyChange])
  const settled = useCallback(
    (id: string) => setActive((current) => (current === id ? '' : current)),
    []
  )
  const input = admission.form.watch('input')
  let notice = ''
  if (!props.verified) notice = 'You do not have permission to start this task.'
  else if (!admission.runtimeAvailable) {
    notice = 'Agent execution is unavailable'
  } else if (admission.unresolved) {
    notice =
      'Run creation result is unknown. Recover the original request before sending another task.'
  } else if (admission.failure) notice = 'Unable to create this run'
  if (admission.failure === 'funding') {
    notice =
      'Your wallet balance is insufficient. Top up your wallet and try again.'
  }
  if (admission.failure === 'expired') {
    notice =
      'Check run history before generating again. The recovery window has ended.'
  }
  return (
    <ConversationSurface
      defaultAction={props.defaultAction}
      name={props.agent.name}
      empty={!turns.length}
      busy={busy}
      onProcessTarget={setTarget}
      processRequest={processRequest}
      onReset={() => {
        setTurns([])
        setSelected('')
        admission.form.setValue('input', '')
      }}
      composer={
        <ConversationComposer
          targetSelector={props.targetSelector}
          value={input}
          onChange={(value) => admission.form.setValue('input', value)}
          onSubmit={(event) => void admission.submit(event)}
          disabled={busy || !admission.allowed}
          sendDisabled={
            admission.busy ||
            !!active ||
            !admission.allowed ||
            admission.failure === 'expired' ||
            (!admission.unresolved && !input.trim())
          }
          recovering={admission.unresolved}
          onRecover={admission.recover}
          notice={
            <>
              {notice && (
                <p role='status' className='text-muted-foreground mb-3 text-sm'>
                  {t(notice)}
                </p>
              )}
              {admission.form.formState.errors.input && (
                <p role='alert' className='text-destructive mb-3 text-sm'>
                  {t('Enter a question within the input limit.')}
                </p>
              )}
            </>
          }
          footer={<WalletBillingNote />}
        />
      }
    >
      {turns.map((turn) => (
        <AgentConversationTurn
          key={turn.id}
          {...props}
          turn={turn}
          target={selected === turn.id ? target : null}
          onSelect={() => {
            setSelected(turn.id)
            setProcessRequest((value) => value + 1)
          }}
          onSettled={settled}
        />
      ))}
    </ConversationSurface>
  )
}

function AgentConversationTurn(props: {
  workspaceId: string
  agent: AgentSummary
  session: WorkspaceWriteSession
  turn: Turn
  target: HTMLDivElement | null
  onSelect: () => void
  onSettled: (id: string) => void
  onAccessLost: () => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const observation = useRunObservation(
    props.workspaceId,
    props.turn.id,
    props.session
  )
  const run = observation.run
  const terminal = !!run && isTerminalRun(run.status)
  const onSettled = props.onSettled
  const onAccessLost = props.onAccessLost
  useEffect(() => {
    if (terminal) onSettled(props.turn.id)
  }, [terminal, onSettled, props.turn.id])
  useEffect(() => {
    if (observation.unavailable) onAccessLost()
  }, [observation.unavailable, onAccessLost])
  const error = observation.query.isError || observation.oversized
  const output = run?.content_allowed ? run.result?.text : undefined
  let message = t('Working on your message…')
  if (terminal) message = t('This run did not return any output.')
  if (run && !run.content_allowed) {
    message = t(
      'You can view this run status, but do not have permission to view its output.'
    )
  }
  const steps = [
    { title: t('Task accepted'), done: !!run, active: false },
    {
      title: t('Model execution'),
      done: terminal && run.status === 'succeeded',
      active: run?.status === 'running',
    },
    {
      title: t('Final answer'),
      done: run?.status === 'succeeded',
      active: false,
    },
  ]
  const process = (
    <>
      {run && <RunStatusBadge status={run.status} />}
      <ol className='studio-agent-steps'>
        {steps.map((step) => (
          <li key={step.title}>
            {step.done && <Check className='size-4' />}
            {!step.done && step.active && (
              <LoaderCircle className='size-4 motion-safe:animate-spin' />
            )}
            {!step.done && !step.active && <Circle className='size-4' />}
            {step.title}
          </li>
        ))}
      </ol>
      <RunCancellation
        workspaceId={props.workspaceId}
        runId={props.turn.id}
        session={props.session}
        run={run}
        onRefresh={observation.refresh}
      />
      {run?.usage_allowed && (
        <p className='text-muted-foreground my-4 text-xs'>
          {t('Confirmed usage')}:{' '}
          {run.consumed_quota === null
            ? t('Awaiting settlement')
            : formatQuotaWithCurrency(Number(run.consumed_quota), { locale })}
          {run.usage_state === 'reconciliation_required' &&
            ` · ${t('Needs reconciliation')}`}
        </p>
      )}
      <RunActivity
        events={observation.events}
        trimmed={observation.trimmed}
        cursorReset={observation.cursorReset}
        description={false}
      />
      <Button
        className='mt-4'
        variant='outline'
        size='sm'
        render={
          <Link
            to='/agent-platform/w/$workspace_id/runs/$run_id'
            params={{ workspace_id: props.workspaceId, run_id: props.turn.id }}
          />
        }
      >
        {t('Open run details')}
      </Button>
    </>
  )
  return (
    <article className='studio-chat-turn'>
      <ConversationQuestion text={props.turn.question} />
      <div className='studio-chat-reply'>
        <div className='studio-chat-reply-heading'>
          <strong>{props.agent.name}</strong>
          {run && <RunStatusBadge status={run.status} />}
        </div>
        {error && <ErrorState onRetry={observation.refresh} />}
        {!error && output && <Markdown breaks>{output}</Markdown>}
        {!error && !output && (
          <p role='status' className='text-muted-foreground text-sm'>
            {message}
          </p>
        )}
        {run?.error_code && (
          <p role='alert' className='text-destructive text-sm'>
            {t('The run did not complete normally')} · {run.error_code}
          </p>
        )}
        <div className='studio-chat-reply-actions'>
          {output && <CopyButton value={output} size='sm' variant='ghost' />}
          <Button
            size='sm'
            variant='ghost'
            onClick={props.onSelect}
            aria-pressed={!!props.target}
          >
            {t('View execution process')}
          </Button>
        </div>
      </div>
      {props.target &&
        createPortal(
          error ? <ErrorState onRetry={observation.refresh} /> : process,
          props.target
        )}
    </article>
  )
}
