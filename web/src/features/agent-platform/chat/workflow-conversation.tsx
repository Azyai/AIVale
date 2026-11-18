import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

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

import {
  startWorkflow,
  WorkflowWriteError,
  type Workflow,
} from '../collaboration/api'
import { useWorkspaceWriteAttempt } from '../hooks/use-workspace-write-attempt'
import { generateWorkspaceWriteKey } from '../lib/workspace-write-fields'
import type { WorkspaceWriteSession } from '../lib/workspace-write-transport'
import {
  ConversationComposer,
  ConversationSurface,
} from './conversation-surface'
import { WorkflowConversationTurn } from './workflow-turn'

import '../collaboration/workflow.css'

export function WorkflowConversation(props: {
  workspaceId: string
  workflow: Workflow
  session: WorkspaceWriteSession
  verified: boolean
  onBusyChange: (busy: boolean) => void
  targetSelector: ReactNode
  defaultAction?: ReactNode
  onAccessLost: () => void
}) {
  const { t } = useTranslation()
  const [input, setInput] = useState('')
  const [turns, setTurns] = useState<{ id: string; question: string }[]>([])
  const [active, setActive] = useState('')
  const [selected, setSelected] = useState('')
  const [processRequest, setProcessRequest] = useState(0)
  const [target, setTarget] = useState<HTMLDivElement | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const intent = useRef<{
    key: string
    expires: number
    input: { version_id: string; input: string }
  } | null>(null)
  const attempt = useWorkspaceWriteAttempt(props.session)
  const occupied = busy || !!active || !!intent.current
  const oversized = new TextEncoder().encode(input).length > 12000
  const onBusyChange = props.onBusyChange
  useEffect(() => {
    onBusyChange(occupied)
  }, [occupied, onBusyChange])
  useEffect(() => () => onBusyChange(false), [onBusyChange])
  const settled = useCallback(
    (id: string) => setActive((current) => (current === id ? '' : current)),
    []
  )
  async function send() {
    if (
      busy ||
      active ||
      !props.verified ||
      !props.workflow.published_version_id
    ) {
      return
    }
    if (!input.trim() || new TextEncoder().encode(input).length > 12000) return
    const controller = attempt.begin()
    if (!controller) return
    const recovering = !!intent.current
    const current = intent.current ?? {
      key: generateWorkspaceWriteKey('create'),
      expires: Date.now() + 120000,
      input: {
        version_id: props.workflow.published_version_id,
        input: input.trim(),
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
      const receipt = await startWorkflow(
        props.workspaceId,
        props.workflow.id,
        current.input,
        current.key,
        props.session,
        controller.signal
      )
      if (!attempt.current(controller)) return
      setTurns((previous) => [
        ...previous,
        { id: receipt.id, question: current.input.input },
      ])
      setActive(receipt.id)
      setSelected(receipt.id)
      setInput('')
      intent.current = null
    } catch (error) {
      if (!attempt.current(controller)) return
      // A rejected or expired session must immediately remove private content,
      // including when we are recovering an uncertain write.
      if (
        error instanceof WorkflowWriteError &&
        [401, 403, 404].includes(error.status ?? 0)
      ) {
        props.onAccessLost()
        return
      }
      if (
        !recovering &&
        error instanceof WorkflowWriteError &&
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
          ? 'Run creation result is unknown. Recover the original request before sending another task.'
          : 'Unable to start this workflow. Check its published version and wallet balance.'
      )
      if (
        !intent.current &&
        error instanceof WorkflowWriteError &&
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
    <ConversationSurface
      defaultAction={props.defaultAction}
      name={props.workflow.name}
      empty={!turns.length}
      busy={occupied}
      onProcessTarget={setTarget}
      processRequest={processRequest}
      onReset={() => {
        setTurns([])
        setSelected('')
        setInput('')
      }}
      composer={
        <ConversationComposer
          targetSelector={props.targetSelector}
          value={input}
          onChange={setInput}
          onSubmit={(event) => {
            event.preventDefault()
            void send()
          }}
          disabled={occupied || !props.verified}
          sendDisabled={
            !props.verified ||
            busy ||
            !!active ||
            !input.trim() ||
            new TextEncoder().encode(input).length > 12000
          }
          recovering={!!intent.current}
          onRecover={() => void send()}
          notice={
            <>
              {failure && (
                <p role='alert' className='text-destructive mb-3 text-sm'>
                  {t(failure)}
                </p>
              )}
              {oversized && (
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
        <WorkflowConversationTurn
          key={turn.id}
          workspaceId={props.workspaceId}
          name={props.workflow.name}
          session={props.session}
          verified={props.verified}
          turn={turn}
          target={selected === turn.id ? target : null}
          onSelect={() => {
            setSelected(turn.id)
            setProcessRequest((value) => value + 1)
          }}
          onSettled={settled}
          onAccessLost={props.onAccessLost}
        />
      ))}
    </ConversationSurface>
  )
}
