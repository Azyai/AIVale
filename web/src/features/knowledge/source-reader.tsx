import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'

import { getKnowledgeDocument } from './api'
import { ChunkList } from './chunk-list'
import { useKnowledgeQuery, type KnowledgeScope } from './queries'
import type { KnowledgeChunk } from './schemas'

export function SourceReader(props: {
  scope: KnowledgeScope
  knowledgeId: string
  source: KnowledgeChunk
  onClose: () => void
}) {
  const { t } = useTranslation()
  const result = useKnowledgeQuery(
    props.scope,
    ['document', props.knowledgeId, props.source.document_id],
    (signal) =>
      getKnowledgeDocument(
        props.scope.workspaceId,
        props.knowledgeId,
        props.source.document_id,
        signal
      ),
    props.scope.canWrite
  )
  if (!props.scope.canWrite || !props.scope.enabled) return null
  const data = result.live ? result.data : undefined
  // Parent-child retrieval keeps the child's ID but returns the full parent
  // and its digest. The document endpoint hashes the child instead.
  const matched = data?.chunks.find(
    (chunk) =>
      chunk.id === props.source.id &&
      (chunk.content_hash === props.source.content_hash ||
        (chunk.parent_content && chunk.parent_content === props.source.content))
  )
  return (
    <Dialog
      open
      contentClassName='shadow-xl'
      title={data?.document.name ?? props.source.document_name}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      {result.isError && (
        <ErrorState
          title={t('Unable to load document')}
          onRetry={() => void result.refetch()}
        />
      )}
      {!result.isError && !data && <LoadingState />}
      {data && (
        <>
          {!matched && (
            <p role='status' className='knowledge-hint mb-3'>
              {t('The source has changed. These are its current passages.')}
            </p>
          )}
          <ChunkList chunks={data.chunks} highlightedId={matched?.id} />
        </>
      )}
    </Dialog>
  )
}
