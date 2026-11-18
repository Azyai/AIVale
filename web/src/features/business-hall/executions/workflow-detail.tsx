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
import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import {
  cancelWorkflow,
  getWorkflowRun,
  isCurrentWorkspaceWriteSession,
  reviewWorkflow,
  WorkflowRunView,
  type ReviewDecision,
} from '@/features/agent-platform/business-hall'

import { ExecutionAccessState, ExecutionQueryState } from './query-state'
import { useExecutionQuery } from './use-execution-query'

export function BusinessWorkflowDetail(props: {
  workspaceId: string
  runId: string
  onChanged: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<string>()
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const controller = useRef<AbortController | undefined>(undefined)
  const heading = useRef<HTMLHeadingElement | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const { query, session, unavailable } = useExecutionQuery(
    props.workspaceId,
    ['workflow', props.runId],
    (signal) => getWorkflowRun(props.workspaceId, props.runId, signal)
  )
  useEffect(() => {
    if (query.isFetchedAfterMount) heading.current?.focus()
  }, [props.runId, query.isFetchedAfterMount])
  const mutation = useMutation({
    retry: false,
    meta: { errorToast: false, errorRedirect: false },
    mutationFn: async (
      intent:
        | { kind: 'cancel' }
        | {
            kind: 'review'
            nodeId: string
            hash: string
            decision: ReviewDecision
          }
    ) => {
      if (!session || !isCurrentWorkspaceWriteSession(session)) {
        throw new Error('Session unavailable')
      }
      controller.current = new AbortController()
      if (intent.kind === 'cancel') {
        return cancelWorkflow(
          props.workspaceId,
          props.runId,
          session,
          controller.current.signal
        )
      }
      return reviewWorkflow(
        props.workspaceId,
        props.runId,
        intent.nodeId,
        intent.hash,
        intent.decision,
        session,
        controller.current.signal
      )
    },
    onSuccess: async () => {
      await query.refetch()
      props.onChanged()
    },
    onError: () => setUncertain(true),
  })
  if (unavailable) return <ExecutionAccessState />
  if (
    query.isError ||
    query.fetchStatus === 'paused' ||
    !query.isFetchedAfterMount ||
    query.data?.kind !== 'ready'
  ) {
    return (
      <ExecutionQueryState
        failed={query.isError || query.fetchStatus === 'paused'}
        onRetry={() => {
          void query.refetch()
        }}
      />
    )
  }
  const busy = mutation.isPending || uncertain || query.isFetching
  return (
    <section
      className='min-w-0 space-y-5 border-t pt-6'
      aria-label={t('Run details')}
    >
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <h3
          ref={heading}
          tabIndex={-1}
          className='focus-visible:ring-ring rounded-sm text-lg font-semibold focus-visible:ring-2'
        >
          {t('Workflow run {{id}}', { id: props.runId })}
        </h3>
        <Button variant='ghost' className='min-h-11' onClick={props.onClose}>
          {t('Close details')}
        </Button>
      </div>
      {uncertain && (
        <div className='space-y-3' role='alert'>
          <p>
            {t(
              'The operation could not be confirmed. Refresh the task before trying again.'
            )}
          </p>
          <Button
            variant='outline'
            className='min-h-11'
            disabled={query.isFetching}
            onClick={() => {
              void query.refetch().then((result) => {
                if (!result.isError && result.data?.kind === 'ready') {
                  setUncertain(false)
                }
              })
            }}
          >
            {t('Refresh')}
          </Button>
        </div>
      )}
      <WorkflowRunView
        run={query.data.value}
        selected={selected}
        onSelect={setSelected}
        onCancel={() => setConfirmCancel(true)}
        busy={busy}
        onReview={(nodeId, hash, decision) =>
          mutation.mutate({ kind: 'review', nodeId, hash, decision })
        }
      />
      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title={t('Stop task?')}
        desc={t(
          'This stops the entire workflow, including active parallel branches. Completed model usage remains charged.'
        )}
        confirmText={t('Stop task')}
        destructive
        disabled={busy}
        isLoading={mutation.isPending}
        handleConfirm={() => {
          setConfirmCancel(false)
          mutation.mutate({ kind: 'cancel' })
        }}
      />
    </section>
  )
}
