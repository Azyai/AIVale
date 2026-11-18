import { Link } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { AgentRunAnswer } from '@/features/agent-platform/runs/components/run-answer'
import { RunCancellation } from '@/features/agent-platform/runs/components/run-cancellation'
import {
  isTerminalRun,
  useRunObservation,
} from '@/features/agent-platform/runs/hooks/use-run-observation'
import type { RunDetail } from '@/features/agent-platform/runs/schemas'
import { formatQuotaWithCurrency } from '@/lib/currency'

import type { KnowledgeScope } from '../queries'

export function KnowledgeChatRun(props: {
  scope: KnowledgeScope
  runId: string
  onFinished: (run: RunDetail) => void
}) {
  const { t } = useTranslation()
  const observation = useRunObservation(
    props.scope.workspaceId,
    props.runId,
    props.scope.session
  )
  const { onDenied } = props.scope
  const onFinished = props.onFinished
  const finished = useRef(false)
  const run = observation.run
  useEffect(() => {
    if (observation.unavailable) onDenied()
  }, [observation.unavailable, onDenied])
  useEffect(() => {
    if (
      props.scope.enabled &&
      props.scope.canWrite &&
      run &&
      isTerminalRun(run.status) &&
      !finished.current
    ) {
      finished.current = true
      onFinished(run)
    }
  }, [run, onFinished, props.scope.enabled, props.scope.canWrite])
  if (!props.scope.enabled || !props.scope.canWrite) return null
  return (
    <div className='knowledge-chat-run'>
      {run ? (
        <>
          <AgentRunAnswer
            run={run}
            observation={observation}
            confirmedCost={formatQuotaWithCurrency(
              Number(run.consumed_quota ?? 0)
            )}
            usageLabel={t(run.usage_state === 'final' ? 'Final' : 'Pending')}
            noOutput={t('Waiting for the Agent result.')}
          />
          <RunCancellation
            workspaceId={props.scope.workspaceId}
            runId={props.runId}
            session={props.scope.session}
            run={run}
            onRefresh={observation.refresh}
          />
        </>
      ) : (
        <div role='status'>
          <p>
            {t(
              observation.query.isError || observation.connection === 'stopped'
                ? 'Unable to refresh the answer. The run may still be active.'
                : 'Loading run...'
            )}
          </p>
          <Button type='button' variant='outline' onClick={observation.refresh}>
            {t('Refresh')}
          </Button>
        </div>
      )}
      <Button
        variant='link'
        render={
          <Link
            to='/agent-platform/w/$workspace_id/runs/$run_id'
            params={{
              workspace_id: props.scope.workspaceId,
              run_id: props.runId,
            }}
          />
        }
      >
        {t('Open run details')}
      </Button>
    </div>
  )
}
