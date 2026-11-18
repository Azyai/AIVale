import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { WalletBillingNote } from '@/features/agent-platform/components/wallet-billing-note'
import { useRunAdmission } from '@/features/agent-platform/runs/hooks/use-run-admission'

import type { KnowledgeScope } from './queries'
import type { RefinementPlan } from './refinement'
import { KnowledgeRefinementResult } from './refinement-result'
import type { KnowledgeDocument } from './schemas'

export function KnowledgeRefinementRun(props: {
  scope: KnowledgeScope
  knowledgeBaseId: string
  document: KnowledgeDocument
  plan: RefinementPlan
  onImported: () => void
  onReset: () => void
}) {
  const { t } = useTranslation()
  const admission = useRunAdmission({
    workspaceId: props.scope.workspaceId,
    agentId: props.plan.agent.id,
    draftRevision: 1,
    currentVersionId: props.plan.agent.current_version_id,
    session: props.scope.session,
    verified: props.scope.enabled && props.scope.canWrite,
    publishedOnly: true,
    initialInput: props.plan.prompt,
    metadata: props.plan.metadata,
    onAccessLost: props.scope.onDenied,
  })
  if (admission.receipt) {
    return (
      <KnowledgeRefinementResult
        scope={props.scope}
        knowledgeBaseId={props.knowledgeBaseId}
        document={props.document}
        runId={admission.receipt.id}
        onImported={props.onImported}
        onReset={props.onReset}
      />
    )
  }
  return (
    <form
      onSubmit={(event) => void admission.submit(event)}
      className='space-y-4'
    >
      <details>
        <summary className='cursor-pointer text-sm font-medium'>
          {t('Review refinement input')}
        </summary>
        <Textarea
          readOnly
          value={props.plan.prompt}
          aria-label={t('Refinement input')}
          className='mt-2 max-h-64 min-h-36'
        />
      </details>
      {!admission.runtimeAvailable && (
        <p role='status' className='text-muted-foreground text-sm'>
          {t('Agent execution is unavailable')}
        </p>
      )}
      <WalletBillingNote />
      {admission.failure && (
        <p role='alert' className='text-destructive text-sm'>
          {admission.unresolved
            ? t('Run creation result is unknown')
            : t('Unable to create this run')}
        </p>
      )}
      {admission.unresolved && (
        <p className='text-muted-foreground text-sm'>
          {t(
            'Keep this page open. Recover the original request to check whether it was accepted without starting a second run.'
          )}
        </p>
      )}
      <div className='flex flex-wrap gap-2'>
        {admission.unresolved ? (
          <Button
            type='button'
            disabled={
              admission.busy ||
              !admission.allowed ||
              admission.failure === 'expired'
            }
            onClick={admission.recover}
          >
            {t('Recover original run')}
          </Button>
        ) : (
          <Button type='submit' disabled={admission.busy || !admission.allowed}>
            {t('Generate refinement')}
          </Button>
        )}
        <Button
          type='button'
          variant='outline'
          disabled={admission.busy || admission.unresolved}
          onClick={props.onReset}
        >
          {t('Change selection')}
        </Button>
        <Button
          type='button'
          variant='ghost'
          render={
            <Link
              to='/agent-platform/w/$workspace_id/runs'
              params={{ workspace_id: props.scope.workspaceId }}
            />
          }
        >
          {t('Run history')}
        </Button>
      </div>
    </form>
  )
}
