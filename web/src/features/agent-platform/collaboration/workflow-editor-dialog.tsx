import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Dialog } from '@/components/dialog'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'

import { useAgentPageContext, usePrivateAgentQuery } from '../agents/queries'
import { AgentWorkspaceReadError } from '../lib/workspace-read-transport'
import { getWorkflow } from './api'
import { WorkflowEditor } from './workflow-editor'

export function WorkflowEditorDialog(props: {
  workspaceId: string
  workflowId?: string
  name?: string
  exampleTask?: string
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const context = useAgentPageContext(props.workspaceId)
  const [selected, setSelected] = useState(props.workflowId)
  const [savedDraftId, setSavedDraftId] = useState<string>()
  const [dirty, setDirty] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (context.verified) setReady(true)
  }, [context.verified])
  const detail = usePrivateAgentQuery(
    ['workflow', props.workspaceId, selected],
    context.session,
    context.verified && Boolean(selected),
    (signal) => getWorkflow(props.workspaceId, selected ?? '', signal)
  )
  const current = detail.data?.kind === 'ready' ? detail.data.data : undefined
  const denied =
    context.denied ||
    (context.verified && !context.canWrite) ||
    detail.data?.kind === 'unavailable' ||
    (detail.error instanceof AgentWorkspaceReadError &&
      [401, 403, 404].includes(detail.error.status ?? 0))
  const failed =
    context.query.isError ||
    context.query.data?.kind === 'error' ||
    context.query.fetchStatus === 'paused' ||
    detail.isError ||
    detail.fetchStatus === 'paused'
  const writable =
    context.verified &&
    context.canWrite &&
    !failed &&
    (!selected || detail.fetchStatus === 'idle')
  const retry = () => {
    void context.query.refetch()
    if (selected) void detail.refetch()
  }
  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) {
            if (dirty && !denied) setConfirm(true)
            else props.onClose()
          }
        }}
        title={
          props.workflowId
            ? (props.name ?? t('Edit workflow'))
            : t('New workflow')
        }
        description={context.detail?.name}
        contentClassName='workflow-editor-dialog sm:max-w-[calc(100vw-2rem)]'
        bodyClassName='agent-studio p-0'
        initialFocus={false}
      >
        {denied ? (
          <EmptyState
            title={t('Workspace unavailable')}
            description={t('Choose a workspace you can access.')}
          />
        ) : (
          <>
            {failed && (
              <ErrorState
                title={t('Unable to load workspace')}
                description={t(
                  'Editing is paused until the connection recovers. Your unsaved changes are kept on this page.'
                )}
                onRetry={retry}
              />
            )}
            {!ready ||
            !context.session ||
            (!current && selected !== savedDraftId && Boolean(selected)) ? (
              <LoadingState />
            ) : (
              <div
                inert={!writable}
                onClickCapture={(event) => {
                  if (!writable) {
                    event.preventDefault()
                    event.stopPropagation()
                  }
                }}
                onSubmitCapture={(event) => {
                  if (!writable) {
                    event.preventDefault()
                    event.stopPropagation()
                  }
                }}
              >
                <WorkflowEditor
                  workspaceId={props.workspaceId}
                  session={context.session}
                  initial={current}
                  exampleTask={props.exampleTask}
                  canWrite={writable}
                  canPublish={
                    writable && context.canPublish && context.verified
                  }
                  workerEnabled={context.workerEnabled}
                  onDirty={setDirty}
                  onSaved={(id) => {
                    if (!selected) setSavedDraftId(id)
                    setSelected(id)
                    props.onSaved()
                  }}
                />
              </div>
            )}
          </>
        )}
      </Dialog>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('Discard unsaved changes?')}
        desc={t(
          'Your saved workflow will stay unchanged. Unsaved edits in this window will be lost.'
        )}
        confirmText={t('Discard changes')}
        destructive
        handleConfirm={() => {
          setConfirm(false)
          props.onClose()
        }}
      />
    </>
  )
}
