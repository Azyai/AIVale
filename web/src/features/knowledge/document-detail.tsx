import { zodResolver } from '@hookform/resolvers/zod'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, MessageSquare, RefreshCw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import {
  deleteKnowledgeDocument,
  getKnowledgeDocument,
  reprocessKnowledgeDocument,
} from './api'
import { ChunkList } from './chunk-list'
import {
  useKnowledgeAction,
  useKnowledgeQuery,
  type KnowledgeScope,
} from './queries'
import { KnowledgeRefinementPanel } from './refinement-panel'
import {
  splitOptionsSchema,
  type KnowledgeDocument,
  type SplitOptions,
} from './schemas'
import { SplitFields } from './split-fields'
import { useSplitModes } from './use-split-modes'

export function DocumentDetail(props: {
  scope: KnowledgeScope
  knowledgeId: string
  documentId: string
  onBack: () => void
  onChanged: () => void
  onAskQuestion?: () => void
  onTestRetrieval?: () => void
}) {
  const { t } = useTranslation()
  const detail = useKnowledgeQuery(
    props.scope,
    ['document', props.knowledgeId, props.documentId],
    (signal) =>
      getKnowledgeDocument(
        props.scope.workspaceId,
        props.knowledgeId,
        props.documentId,
        signal
      ),
    props.scope.canWrite
  )
  const [deleting, setDeleting] = useState(false)
  const modes = useSplitModes()
  const deletion = useKnowledgeAction(
    props.scope,
    (_input: void, signal) =>
      deleteKnowledgeDocument(
        props.scope.workspaceId,
        props.knowledgeId,
        props.documentId,
        props.scope.session,
        signal
      ),
    () => {
      toast.success(t('Document deleted'))
      props.onChanged()
      props.onBack()
    }
  )
  const scope = { ...props.scope, enabled: props.scope.enabled && detail.live }
  if (props.scope.enabled && !props.scope.canWrite) {
    return (
      <EmptyState
        title={t('Source content is unavailable for your role')}
        action={
          <Button onClick={props.onBack}>{t('Back to documents')}</Button>
        }
      />
    )
  }
  return (
    <section className='knowledge-document-detail'>
      <Button variant='ghost' onClick={props.onBack}>
        <ArrowLeft size={16} aria-hidden='true' />
        {t('Back to documents')}
      </Button>
      {detail.isError && (
        <ErrorState
          title={t('Unable to load document')}
          onRetry={() => void detail.refetch()}
        />
      )}
      {!detail.data && !detail.isError && <LoadingState />}
      {detail.data && (
        <>
          <div className='knowledge-section-heading'>
            <div>
              <h2 className='break-all'>{detail.data.document.name}</h2>
              <p>
                {t('{{count}} chunks', {
                  count: detail.data.document.chunk_count,
                })}{' '}
                ·{' '}
                {
                  modes.find(
                    (mode) => mode.value === detail.data.document.split_mode
                  )?.label
                }
              </p>
              {detail.data.document.source_document_id && (
                <p>
                  {t('Derived from document {{id}}', {
                    id: detail.data.document.source_document_id,
                  })}
                </p>
              )}
              {detail.data.document.source_run_id && (
                <Button
                  variant='link'
                  className='px-0'
                  render={
                    <Link
                      to='/agent-platform/w/$workspace_id/runs/$run_id'
                      params={{
                        workspace_id: props.scope.workspaceId,
                        run_id: detail.data.document.source_run_id,
                      }}
                    />
                  }
                >
                  {t('View refinement run')}
                </Button>
              )}
            </div>
            <div className='flex flex-wrap gap-2'>
              {props.onTestRetrieval &&
                detail.data.document.status === 'ready' &&
                detail.data.document.chunk_count > 0 && (
                  <Button
                    variant='outline'
                    disabled={!scope.enabled || !scope.canWrite}
                    onClick={props.onTestRetrieval}
                  >
                    {t('Test retrieval')}
                  </Button>
                )}
              {props.onAskQuestion &&
                detail.data.document.status === 'ready' &&
                detail.data.document.chunk_count > 0 && (
                  <Button
                    disabled={!scope.enabled}
                    onClick={props.onAskQuestion}
                  >
                    <MessageSquare size={16} aria-hidden='true' />
                    {t('Ask a question')}
                  </Button>
                )}
              <Button
                variant='outline'
                disabled={
                  !scope.enabled || !scope.canWrite || deletion.isPending
                }
                onClick={() => setDeleting(true)}
              >
                <Trash2 size={16} aria-hidden='true' />
                {t('Delete document')}
              </Button>
            </div>
          </div>
          <Tabs defaultValue='chunks'>
            <TabsList variant='line'>
              <TabsTrigger value='chunks'>{t('Chunks')}</TabsTrigger>
              <TabsTrigger value='refinement'>
                {t('AI knowledge refinement')}
              </TabsTrigger>
              <TabsTrigger value='settings'>
                {t('Reprocess document')}
              </TabsTrigger>
            </TabsList>
            <TabsContent value='chunks'>
              <ChunkList chunks={detail.data.chunks} />
            </TabsContent>
            <TabsContent value='refinement' keepMounted>
              <KnowledgeRefinementPanel
                workspaceId={props.scope.workspaceId}
                knowledgeBaseId={props.knowledgeId}
                document={detail.data.document}
                chunks={detail.data.chunks}
                scope={scope}
                onImported={props.onChanged}
              />
            </TabsContent>
            <TabsContent value='settings'>
              <ReprocessDocument
                key={detail.data.document.revision}
                document={detail.data.document}
                knowledgeId={props.knowledgeId}
                scope={scope}
                onChanged={() => {
                  props.onChanged()
                  void detail.refetch()
                }}
              />
            </TabsContent>
          </Tabs>
        </>
      )}
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t('Delete document?')}
        desc={t(
          'Its chunks will be removed from new retrievals. Existing execution history keeps its recorded results.'
        )}
        destructive
        confirmText={t('Delete document')}
        disabled={!scope.enabled || !scope.canWrite}
        isLoading={deletion.isPending}
        handleConfirm={() => deletion.mutate()}
      />
    </section>
  )
}
function ReprocessDocument(props: {
  scope: KnowledgeScope
  knowledgeId: string
  document: KnowledgeDocument
  onChanged: () => void
}) {
  const { t } = useTranslation()
  const [confirming, setConfirming] = useState<SplitOptions>()
  const form = useForm<SplitOptions>({
    resolver: zodResolver(splitOptionsSchema),
    defaultValues: {
      split_mode: props.document.split_mode,
      chunk_size: props.document.chunk_size,
      chunk_overlap: props.document.chunk_overlap,
      child_chunk_size: props.document.child_chunk_size,
    },
  })
  const mutation = useKnowledgeAction(
    props.scope,
    (values: SplitOptions, signal) =>
      reprocessKnowledgeDocument(
        props.scope.workspaceId,
        props.knowledgeId,
        props.document,
        values,
        props.scope.session,
        signal
      ),
    () => {
      setConfirming(undefined)
      toast.success(t('Document reprocessed'))
      props.onChanged()
    }
  )
  const disabled =
    !props.scope.enabled || !props.scope.canWrite || mutation.isPending
  return (
    <form
      className='grid max-w-2xl gap-6 py-5'
      onSubmit={form.handleSubmit(setConfirming)}
    >
      <p className='knowledge-description'>
        {t(
          'Apply a different splitting strategy to the stored source. New retrievals will use the replacement chunks.'
        )}
      </p>
      <SplitFields form={form} disabled={disabled} />
      <Button type='submit' className='justify-self-start' disabled={disabled}>
        <RefreshCw size={16} aria-hidden='true' />
        {t('Reprocess document')}
      </Button>
      <ConfirmDialog
        open={Boolean(confirming)}
        onOpenChange={(open) => {
          if (!open) setConfirming(undefined)
        }}
        title={t('Replace document chunks?')}
        desc={t(
          'The current chunks will be replaced using these settings. The original extracted text is kept.'
        )}
        confirmText={t('Reprocess document')}
        disabled={disabled}
        isLoading={mutation.isPending}
        handleConfirm={() => {
          if (confirming) mutation.mutate(confirming)
        }}
      />
    </form>
  )
}
