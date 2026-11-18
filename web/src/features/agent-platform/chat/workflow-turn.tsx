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
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { CopyButton } from '@/components/copy-button'
import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import { Markdown } from '@/components/ui/markdown'

import { usePrivateAgentQuery } from '../agents/queries'
import {
  cancelWorkflow,
  getWorkflowRun,
  reviewWorkflow,
  type ReviewDecision,
} from '../collaboration/api'
import { WorkflowCanvas } from '../collaboration/canvas'
import { statusKeys } from '../collaboration/constants'
import { WorkflowKnowledgeSources } from '../collaboration/knowledge-result'
import { WorkflowRunView } from '../collaboration/run-view'
import { useWorkspaceWriteAttempt } from '../hooks/use-workspace-write-attempt'
import type { WorkspaceWriteSession } from '../lib/workspace-write-transport'
import { ConversationQuestion } from './conversation-surface'

function workflowFinished(status: string) {
  return ['succeeded', 'failed', 'cancelled', 'timed_out', 'rejected'].includes(
    status
  )
}

export function WorkflowConversationTurn(props: {
  workspaceId: string
  name: string
  session: WorkspaceWriteSession
  verified: boolean
  turn: { id: string; question: string }
  target: HTMLDivElement | null
  onSelect: () => void
  onSettled: (id: string) => void
  onAccessLost: () => void
}) {
  const { t } = useTranslation()
  const [node, setNode] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [confirm, setConfirm] = useState(false)
  const attempt = useWorkspaceWriteAttempt(props.session)
  const observation = usePrivateAgentQuery(
    ['conversation-workflow-run', props.workspaceId, props.turn.id],
    props.session,
    props.verified,
    (signal) => getWorkflowRun(props.workspaceId, props.turn.id, signal),
    (data) => (!data || !workflowFinished(data.status) ? 1500 : 30000)
  )
  const run =
    observation.data?.kind === 'ready' && !observation.isError
      ? observation.data.data
      : undefined
  const onSettled = props.onSettled
  const onAccessLost = props.onAccessLost
  const terminal = !!run && workflowFinished(run.status)
  useEffect(() => {
    if (terminal) onSettled(props.turn.id)
  }, [terminal, props.turn.id, onSettled])
  useEffect(() => {
    if (observation.data?.kind === 'unavailable') onAccessLost()
  }, [observation.data?.kind, onAccessLost])
  async function control(review?: {
    id: string
    hash: string
    decision: ReviewDecision
  }) {
    if (busy || !props.verified || !run || observation.isFetching) return
    const controller = attempt.begin()
    if (!controller) return
    setBusy(true)
    setFailure('')
    try {
      if (review) {
        await reviewWorkflow(
          props.workspaceId,
          run.id,
          review.id,
          review.hash,
          review.decision,
          props.session,
          controller.signal
        )
      } else {
        await cancelWorkflow(
          props.workspaceId,
          run.id,
          props.session,
          controller.signal
        )
      }
      if (attempt.current(controller)) {
        setConfirm(false)
        void observation.refetch()
      }
    } catch {
      if (attempt.current(controller)) {
        setFailure(
          'The action was not confirmed. Refresh the run before trying again.'
        )
        void observation.refetch()
      }
    } finally {
      if (attempt.current(controller)) setBusy(false)
      attempt.finish(controller)
    }
  }
  const process = (
    <div className='workflow-studio'>
      {failure && (
        <p role='alert' className='text-destructive mb-3 text-sm'>
          {t(failure)}
        </p>
      )}
      {observation.isError && (
        <ErrorState onRetry={() => void observation.refetch()} />
      )}
      {run && (
        <>
          <div
            className='studio-chat-flow'
            aria-label={t('Workflow execution graph')}
          >
            <WorkflowCanvas
              graph={run.graph}
              run={run}
              selected={node}
              onSelect={setNode}
              preview
            />
          </div>
          <WorkflowRunView
            run={run}
            selected={node}
            onSelect={setNode}
            onCancel={() => setConfirm(true)}
            busy={busy}
            reviewDisabled={!props.verified || observation.isFetching}
            onReview={(id, hash, decision) =>
              void control({ id, hash, decision })
            }
            processOnly
          />
        </>
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('Stop task')}
        desc={t(
          'Completed work remains in the run history. Already incurred usage is retained.'
        )}
        confirmText={t('Stop task')}
        disabled={busy}
        handleConfirm={() => void control()}
      />
    </div>
  )
  let message = t('Working on your message…')
  if (run?.status === 'succeeded') message = t('Empty output')
  else if (terminal) message = t('No final answer was produced.')
  else if (
    run &&
    Object.values(run.nodes).some((item) => item.status === 'waiting_review')
  ) {
    message = t('Awaiting your review')
  }
  return (
    <article className='studio-chat-turn'>
      <ConversationQuestion text={props.turn.question} />
      <div className='studio-chat-reply'>
        <div className='studio-chat-reply-heading'>
          <strong>{props.name}</strong>
          {run && (
            <span className='text-muted-foreground'>
              {t(statusKeys[run.status])}
            </span>
          )}
        </div>
        {observation.isError && (
          <ErrorState onRetry={() => void observation.refetch()} />
        )}
        {!observation.isError && run?.output && (
          <Markdown breaks>{run.output}</Markdown>
        )}
        {!observation.isError && !run?.output && (
          <p role='status' className='text-muted-foreground text-sm'>
            {message}
          </p>
        )}
        {run?.error_code && (
          <p role='alert' className='text-destructive text-sm'>
            {run.error_code}
          </p>
        )}
        {!observation.isError && run && <WorkflowKnowledgeSources run={run} />}
        <div className='studio-chat-reply-actions'>
          {run?.output && (
            <CopyButton value={run.output} size='sm' variant='ghost' />
          )}
          <Button
            variant='ghost'
            size='sm'
            onClick={props.onSelect}
            aria-pressed={!!props.target}
          >
            {t('View execution process')}
          </Button>
        </div>
      </div>
      {props.target && createPortal(process, props.target)}
    </article>
  )
}
