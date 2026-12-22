import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { LoadingState } from '@/components/loading-state'
import { Button, buttonVariants } from '@/components/ui/button'
import { CreateAgent } from '@/features/agent-platform/agents/components/create-agent'
import { agentKnowledgeBaseIdSchema } from '@/features/agent-platform/agents/schemas'
import { AgentDebugPanel } from '@/features/agent-platform/runs/components/debug-panel'

import type { KnowledgeExample } from './examples'
import type { KnowledgeScope } from './queries'
import type { KnowledgeBase } from './schemas'

export function KnowledgeAgent(props: {
  scope: KnowledgeScope
  base: KnowledgeBase
  question: string
  examples: KnowledgeExample[]
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<{ id: string; revision?: number }>()
  const [open, setOpen] = useState(false)
  const [conflict, setConflict] = useState(false)
  if (
    !props.scope.canWrite ||
    !props.base.chunk_count ||
    !agentKnowledgeBaseIdSchema.safeParse(props.base.id).success
  ) {
    return null
  }
  const question = props.question.trim()
  const matching = props.examples.find((example) =>
    example.questions.includes(question)
  )
  const sample =
    matching ??
    (props.base.document_count === 1 ? props.examples[0] : undefined)
  if (!draft) {
    return (
      <CreateAgent
        key={sample?.role ?? 'general'}
        workspaceId={props.scope.workspaceId}
        session={props.scope.session}
        verified={props.scope.enabled}
        source={props.base}
        roleKey={sample?.role}
        onAccessLost={props.scope.onDenied}
        onCreated={(id, needsReview, revision) => {
          setDraft({ id, revision: needsReview ? undefined : revision })
          setOpen(true)
        }}
      />
    )
  }
  const params = { workspace_id: props.scope.workspaceId, agent_id: draft.id }
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          type='button'
          variant='outline'
          size='sm'
          disabled={!props.scope.enabled}
        >
          {t('Open saved draft')}
        </Button>
      }
      title={
        draft.revision && props.scope.enabled
          ? t('Agent linked to “{{name}}”', { name: props.base.name })
          : t('Open saved draft')
      }
      description={
        draft.revision
          ? t(
              'Check the question before starting a run. Your knowledge chat stays here.'
            )
          : t('Review the saved draft before making further changes.')
      }
    >
      {!props.scope.enabled && (
        <LoadingState inline message={t('Checking workspace access...')} />
      )}
      <div hidden={!props.scope.enabled} inert={!props.scope.enabled}>
        <div className='mb-5 flex flex-wrap gap-2'>
          <Link
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
            to='/agent-platform/w/$workspace_id/agents/$agent_id/edit'
            params={params}
          >
            {t('Configure Agent')}
          </Link>
          <Link
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
            to='/agent-platform/w/$workspace_id/agents/$agent_id'
            params={params}
          >
            {t('Open Agent')}
          </Link>
        </div>
        {conflict && <p role='alert'>{t('This draft has changed')}</p>}
        {draft.revision && open && (
          <AgentDebugPanel
            workspaceId={props.scope.workspaceId}
            agentId={draft.id}
            session={props.scope.session}
            draftRevision={draft.revision}
            verified={props.scope.enabled}
            disabled={conflict}
            initialInput={question || sample?.questions[0]}
            onAccessLost={props.scope.onDenied}
            onRevisionConflict={() => setConflict(true)}
          />
        )}
      </div>
    </Dialog>
  )
}
