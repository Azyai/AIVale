import { Link } from '@tanstack/react-router'
import { Sparkles } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Markdown } from '@/components/ui/markdown'
import { Textarea } from '@/components/ui/textarea'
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

import { useWorkspaceWriteAttempt } from '../../hooks/use-workspace-write-attempt'
import { generateWorkspaceWriteKey } from '../../lib/workspace-write-fields'
import type { WorkspaceWriteSession } from '../../lib/workspace-write-transport'
import { AgentRunApiError, createInstructionRun, getRun } from '../../runs/api'
import type { DebugRunInput } from '../../runs/schemas'
import { usePrivateAgentQuery } from '../queries'

export function InstructionWriter(props: {
  workspaceId: string
  agentId: string
  draftRevision: number
  session: WorkspaceWriteSession
  model: string
  disabled: boolean
  onApply: (text: string) => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [brief, setBrief] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [runId, setRunId] = useState('')
  const intent = useRef<{
    input: DebugRunInput
    key: string
    expires: number
  } | null>(null)
  const attempt = useWorkspaceWriteAttempt(props.session)
  const query = usePrivateAgentQuery(
    ['instruction-result', props.workspaceId, runId],
    props.session,
    open && !!runId,
    (signal) => getRun(props.workspaceId, runId, signal),
    (data) =>
      !data || ['queued', 'running', 'cancelling'].includes(data.status)
        ? 1500
        : false
  )
  const run =
    query.data?.kind === 'ready' && !query.isError ? query.data.data : undefined
  const result =
    run?.status === 'succeeded' && run.content_allowed
      ? run.result?.text
      : undefined
  const running =
    !!runId &&
    (!run || ['queued', 'running', 'cancelling'].includes(run.status))
  async function generate() {
    if (
      busy ||
      running ||
      props.disabled ||
      !props.model ||
      !brief.trim() ||
      new TextEncoder().encode(brief).length > 12000
    ) {
      return
    }
    const controller = attempt.begin()
    if (!controller) return
    const recovering = !!intent.current
    const current = intent.current ?? {
      key: generateWorkspaceWriteKey('create'),
      expires: Date.now() + 23 * 60 * 60 * 1000,
      input: {
        draft_revision: props.draftRevision,
        input: { text: brief.trim(), model: props.model },
      },
    }
    if (Date.now() >= current.expires) {
      setFailure(
        'Check run history before generating again. The recovery window has ended.'
      )
      attempt.finish(controller)
      return
    }
    intent.current = current
    setBusy(true)
    setFailure('')
    try {
      const receipt = await createInstructionRun(
        props.workspaceId,
        props.agentId,
        current.input,
        current.key,
        props.session,
        controller.signal
      )
      if (!attempt.current(controller)) return
      setRunId(receipt.id)
      intent.current = null
    } catch (error) {
      if (!attempt.current(controller)) return
      if (
        !recovering &&
        error instanceof AgentRunApiError &&
        error.status &&
        error.status < 500 &&
        !error.retryable &&
        ![
          'INVALID_RESPONSE',
          'AG_REQUEST_IN_PROGRESS',
          'AG_IDEMPOTENCY_CONFLICT',
        ].includes(error.code)
      ) {
        intent.current = null
      }
      setFailure(
        intent.current
          ? 'Generation acceptance is unknown. Recover the same request to avoid duplicate charges.'
          : 'Unable to generate instructions. Check the selected model, wallet balance and execution service.'
      )
      if (
        !intent.current &&
        error instanceof AgentRunApiError &&
        error.code === 'AG_FUNDING_UNAVAILABLE'
      ) {
        setFailure(
          'Your wallet balance is insufficient. Top up your wallet and try again.'
        )
      }
    } finally {
      if (attempt.current(controller)) setBusy(false)
      attempt.finish(controller)
    }
  }
  return (
    <>
      <Button
        type='button'
        variant='outline'
        disabled={props.disabled || !props.model}
        onClick={() => setOpen(true)}
      >
        <Sparkles aria-hidden='true' />
        {t('Write with AI')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next)
        }}
        title={t('Write Agent instructions')}
        description={t(
          'Describe the role and result you want. Review the generated instructions before applying them.'
        )}
        contentClassName='agent-studio sm:max-w-2xl'
      >
        <Field>
          <FieldLabel htmlFor='instruction-brief'>
            {t('What should this Agent do?')}
          </FieldLabel>
          <Textarea
            id='instruction-brief'
            rows={4}
            value={brief}
            disabled={busy || running || !!intent.current}
            onChange={(event) => setBrief(event.target.value)}
          />
        </Field>
        <div className='my-4'>
          <WalletBillingNote />
        </div>
        {failure && (
          <p role='alert' className='text-destructive my-4 text-sm'>
            {t(failure)}
          </p>
        )}
        {query.isError && (
          <p role='alert'>
            {t('Unable to read the generation result.')}{' '}
            <Button variant='ghost' onClick={() => void query.refetch()}>
              {t('Retry')}
            </Button>
          </p>
        )}
        {running && (
          <p role='status' className='my-4 text-sm'>
            {t('Writing instructions with {{model}}…', { model: props.model })}
          </p>
        )}
        {run && !running && !result && (
          <p role='alert'>
            {t(
              'No instructions were generated. Check the run details before trying again.'
            )}
          </p>
        )}
        {result && (
          <div className='my-5 max-h-80 overflow-auto rounded-lg border p-4 text-sm leading-7'>
            <Markdown>{result}</Markdown>
          </div>
        )}
        {runId && (
          <Link
            to='/agent-platform/w/$workspace_id/runs/$run_id'
            params={{ workspace_id: props.workspaceId, run_id: runId }}
            target='_blank'
            rel='noopener noreferrer'
            className='text-muted-foreground text-sm underline underline-offset-4'
          >
            {t('Open run details')}
          </Link>
        )}
        <div className='mt-5 flex justify-end gap-2'>
          <Button
            type='button'
            variant='outline'
            disabled={
              busy ||
              running ||
              !brief.trim() ||
              new TextEncoder().encode(brief).length > 12000
            }
            onClick={() => void generate()}
          >
            {t(
              intent.current ? 'Recover original run' : 'Generate instructions'
            )}
          </Button>
          {result && (
            <Button
              type='button'
              disabled={
                props.disabled ||
                new TextEncoder().encode(result).length > 32768
              }
              onClick={() => {
                props.onApply(result)
                setOpen(false)
              }}
            >
              {t('Use these instructions')}
            </Button>
          )}
        </div>
      </Dialog>
    </>
  )
}
