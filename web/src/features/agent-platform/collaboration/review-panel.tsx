import { UserRoundCheck, Check, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Markdown } from '@/components/ui/markdown'
import { toIntlLocale } from '@/i18n/languages'

import type { WorkflowRun, ReviewDecision } from './api'

export function WorkflowReviewPanel(props: {
  run: WorkflowRun
  busy: boolean
  onReview: (nodeId: string, hash: string, decision: ReviewDecision) => void
}) {
  const { t, i18n } = useTranslation()
  const [rejectNode, setRejectNode] = useState<string | null>(null)
  const pending = props.run.graph.nodes.filter(
    (node) =>
      props.run.nodes[node.id]?.status === 'waiting_review' &&
      props.run.nodes[node.id]?.review
  )
  const canDecide =
    props.run.status === 'running' &&
    !props.busy &&
    (!props.run.deadline_at || Date.now() < props.run.deadline_at)
  const rejectedReview = rejectNode
    ? props.run.nodes[rejectNode]?.review
    : undefined
  if (!pending.length || props.run.status !== 'running') return null
  return (
    <section className='workflow-review' aria-label={t('Awaiting your review')}>
      <div className='flex items-center gap-2'>
        <UserRoundCheck size={20} aria-hidden='true' />
        <h3>{t('Your decision is needed')}</h3>
      </div>
      <p>
        {t('Read the content below before allowing the next steps to run.')}
      </p>
      {props.run.deadline_at && (
        <p className='workflow-review-deadline'>
          {t('Task expires at {{time}}', {
            time: new Intl.DateTimeFormat(
              toIntlLocale(i18n.resolvedLanguage || i18n.language),
              { hour: '2-digit', minute: '2-digit' }
            ).format(props.run.deadline_at),
          })}
        </p>
      )}
      {pending.map((node) => {
        const review = props.run.nodes[node.id].review
        if (!review) return null
        return (
          <section key={node.id} className='workflow-review-item'>
            <h4>{node.name}</h4>
            <div
              className='workflow-review-content'
              tabIndex={0}
              role='region'
              aria-label={t('Content to review: {{name}}', { name: node.name })}
            >
              {review.content ? (
                <Markdown breaks>{review.content}</Markdown>
              ) : (
                <p>{t('Empty output')}</p>
              )}
            </div>
            <div className='workflow-review-actions'>
              <Button
                disabled={!canDecide}
                onClick={() =>
                  props.onReview(node.id, review.content_hash, 'approve')
                }
              >
                <Check size={16} />
                {t('Approve and continue')}
              </Button>
              <Button
                disabled={!canDecide}
                variant='outline'
                onClick={() => setRejectNode(node.id)}
              >
                <X size={16} />
                {t('Decline and stop')}
              </Button>
            </div>
          </section>
        )
      })}
      <ConfirmDialog
        open={
          !!rejectNode &&
          props.run.nodes[rejectNode]?.status === 'waiting_review'
        }
        onOpenChange={(open) => {
          if (!open) setRejectNode(null)
        }}
        title={t('Decline this result?')}
        desc={t(
          'This stops the entire workflow, including active parallel branches. Completed model usage remains charged.'
        )}
        confirmText={t('Decline and stop')}
        destructive
        disabled={!canDecide}
        isLoading={props.busy}
        handleConfirm={() => {
          if (rejectNode && rejectedReview) {
            props.onReview(rejectNode, rejectedReview.content_hash, 'reject')
          }
          setRejectNode(null)
        }}
      />
    </section>
  )
}
