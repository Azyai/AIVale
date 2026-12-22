import { Check, LoaderCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { Markdown } from '@/components/ui/markdown'
import { formatQuotaWithCurrency } from '@/lib/currency'

import type { WorkflowRun, ReviewDecision } from './api'
import { statusKeys } from './constants'
import {
  WorkflowKnowledgeResult,
  WorkflowKnowledgeSources,
} from './knowledge-result'
import { WorkflowReviewPanel } from './review-panel'

export function WorkflowRunView(props: {
  run: WorkflowRun
  selected?: string
  onSelect: (id: string) => void
  onCancel: () => void
  busy: boolean
  reviewDisabled?: boolean
  processOnly?: boolean
  onReview?: (nodeId: string, hash: string, decision: ReviewDecision) => void
}) {
  const { t } = useTranslation()
  const run = props.run
  const selected = props.selected && run.nodes[props.selected]
  const selectedNode = run.graph.nodes.find(
    (node) => node.id === props.selected
  )
  const total = Object.values(run.nodes).reduce(
    (sum, node) => sum + Number(node.consumed_quota),
    0
  )
  const hasFinalOutput = run.status === 'succeeded' && run.output !== ''
  let finalNotice = t(
    'The final answer appears here after the selected branches finish.'
  )
  if (run.status === 'succeeded') {
    finalNotice = t('Empty output')
  } else if (['failed', 'cancelled', 'timed_out'].includes(run.status)) {
    finalNotice = t('No final answer was produced.')
  }
  let failureNotice = t(
    'The workflow stopped. Review the failed node before running again.'
  )
  if (run.error_code === 'AG_PAYLOAD_TOO_LARGE') {
    const knowledgeFailed = run.graph.nodes.some(
      (node) =>
        node.kind === 'knowledge' &&
        run.nodes[node.id]?.status === 'failed' &&
        run.nodes[node.id].error_code === run.error_code
    )
    failureNotice = knowledgeFailed
      ? t(
          'The knowledge step exceeded its size limit. If source passages are long, reprocess the document with a smaller chunk size. You can also shorten the search query or retrieve fewer passages before retrying.'
        )
      : t(
          'Tool results exceeded this workflow’s storage limit. Shorten the input or split the workflow.'
        )
  }
  return (
    <div className='workflow-run-detail'>
      <div className='flex items-center justify-between gap-3'>
        <h3 className='font-semibold'>{t('Execution')}</h3>
        <span className='text-sm'>
          {t(
            Object.values(run.nodes).some(
              (node) => node.status === 'waiting_review'
            ) && run.status === 'running'
              ? 'Awaiting your review'
              : statusKeys[run.status]
          )}
        </span>
      </div>
      {!props.processOnly && <p className='workflow-task-text'>{run.input}</p>}
      {props.onReview && (
        <WorkflowReviewPanel
          run={run}
          busy={props.busy || !!props.reviewDisabled}
          onReview={props.onReview}
        />
      )}
      {run.status === 'running' && (
        <Button
          variant='outline'
          size='sm'
          disabled={props.busy}
          onClick={props.onCancel}
        >
          {t('Stop task')}
        </Button>
      )}
      {run.error_code && (
        <p role='alert' className='text-destructive text-sm'>
          {failureNotice}
          <span className='mt-1 block text-xs'>{run.error_code}</span>
        </p>
      )}
      <ol className='workflow-activity' aria-label={t('Task activity')}>
        {run.graph.nodes.map((node) => {
          const state = run.nodes[node.id]
          return (
            <li key={node.id}>
              <Button
                className='workflow-activity-row'
                variant='ghost'
                onClick={() => props.onSelect(node.id)}
                aria-pressed={props.selected === node.id}
              >
                {state?.status === 'running' ? (
                  <LoaderCircle
                    size={15}
                    className='motion-safe:animate-spin'
                  />
                ) : (
                  <Check
                    size={15}
                    className={
                      state?.status === 'succeeded' ? '' : 'opacity-20'
                    }
                  />
                )}
                <span className='min-w-0 flex-1 truncate text-left'>
                  {node.name}
                </span>
                <span className='text-muted-foreground text-xs'>
                  {t(statusKeys[state?.status ?? 'pending'])}
                </span>
              </Button>
            </li>
          )
        })}
      </ol>
      {selectedNode?.kind !== 'knowledge' && (
        <WorkflowKnowledgeSources run={run} />
      )}
      {selected && selected.status !== 'waiting_review' && (
        <section className='workflow-node-result'>
          <h4>{selectedNode?.name}</h4>
          {selected.review?.decision && (
            <p className='text-muted-foreground text-sm'>
              {t(
                selected.review.decision === 'approve'
                  ? 'You approved this content.'
                  : 'You declined this content.'
              )}
            </p>
          )}
          {selected.review?.decision === 'reject' && (
            <Markdown breaks>{selected.review.content}</Markdown>
          )}
          {!!selected.output && selectedNode?.kind === 'knowledge' && (
            <WorkflowKnowledgeResult output={selected.output} />
          )}
          {!!selected.output && selectedNode?.kind !== 'knowledge' && (
            <Markdown breaks>{selected.output}</Markdown>
          )}
          {!selected.output && (
            <p className='text-muted-foreground text-sm'>
              {selected.status === 'succeeded'
                ? t('Empty output')
                : t('This node has not produced an output yet.')}
            </p>
          )}
          {selected.error_code && (
            <p className='text-destructive text-sm'>{selected.error_code}</p>
          )}
        </section>
      )}
      {!props.processOnly && (
        <div className='workflow-final-answer'>
          <div className='flex items-center justify-between'>
            <h3>{t('Final answer')}</h3>
            {hasFinalOutput && (
              <CopyButton value={run.output} size='icon' variant='ghost' />
            )}
          </div>
          {hasFinalOutput ? (
            <Markdown breaks>{run.output}</Markdown>
          ) : (
            <p className='text-muted-foreground text-sm'>{finalNotice}</p>
          )}
        </div>
      )}
      <p className='text-muted-foreground text-xs'>
        {t('Confirmed usage')}: {formatQuotaWithCurrency(total)}
        {Object.values(run.nodes).some(
          (node) => node.usage_state === 'reconciliation_required'
        ) && ` · ${t('Reconciliation required')}`}
      </p>
    </div>
  )
}
