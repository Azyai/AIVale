import { randomUUID } from '@/lib/random-id'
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
import { formatQuotaWithCurrency } from '@/lib/currency'

import { knowledgeWrite } from './api'
import { useKnowledgeAction, type KnowledgeScope } from './queries'
import {
  defaultSplitOptions,
  documentDetailSchema,
  type KnowledgeDocument,
} from './schemas'

export function KnowledgeRefinementResult(props: {
  scope: KnowledgeScope
  knowledgeBaseId: string
  document: KnowledgeDocument
  runId: string
  onImported: () => void
  onReset: () => void
}) {
  const { t } = useTranslation()
  const observation = useRunObservation(
    props.scope.workspaceId,
    props.runId,
    props.scope.session
  )
  const key = useRef(randomUUID())
  const onDenied = props.scope.onDenied
  useEffect(() => {
    if (observation.unavailable) onDenied()
  }, [observation.unavailable, onDenied])
  const run = observation.run
  const imported = useKnowledgeAction(
    props.scope,
    (_input: void, signal) =>
      knowledgeWrite(
        `/api/agent-platform/workspaces/${props.scope.workspaceId}/knowledge-bases/${props.knowledgeBaseId}/documents/${props.document.id}/derive`,
        {
          run_id: props.runId,
          source_revision: props.document.revision,
          ...defaultSplitOptions,
        },
        documentDetailSchema,
        props.scope.session,
        signal,
        'post',
        key.current
      ),
    props.onImported
  )
  if (!run) {
    return (
      <div role='status' className='space-y-2'>
        <p>{t('Loading run...')}</p>
        <Button variant='outline' onClick={observation.refresh}>
          {t('Refresh')}
        </Button>
      </div>
    )
  }
  return (
    <div className='space-y-4'>
      <AgentRunAnswer
        run={run}
        observation={observation}
        confirmedCost={formatQuotaWithCurrency(Number(run.consumed_quota ?? 0))}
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
      <p className='text-muted-foreground text-sm'>
        {t(
          'Check the generated claims against the source excerpts. Importing creates a separate document and preserves the original.'
        )}
      </p>
      {imported.isSuccess && (
        <p role='status'>
          {t('Derived document added to the knowledge base.')}
        </p>
      )}
      <div className='flex flex-wrap gap-2'>
        <Button
          disabled={
            !props.scope.enabled ||
            !props.scope.canWrite ||
            run.status !== 'succeeded' ||
            !run.content_allowed ||
            !run.result?.text ||
            imported.isPending ||
            imported.isSuccess
          }
          onClick={() => imported.mutate()}
        >
          {t('Reviewed: add to knowledge base')}
        </Button>
        <Button
          variant='outline'
          disabled={!isTerminalRun(run.status) || imported.isPending}
          onClick={props.onReset}
        >
          {t('New refinement')}
        </Button>
        <Button
          variant='ghost'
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
    </div>
  )
}
