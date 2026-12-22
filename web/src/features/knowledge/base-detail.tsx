import { FileText, FileUp, MessageSquare, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import {
  StaticDataTable,
  type StaticDataTableColumn,
} from '@/components/data-table'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import { deleteKnowledgeBase, listKnowledgeDocuments } from './api'
import { DocumentDetail } from './document-detail'
import { DocumentUpload } from './document-upload'
import { examplesInLibrary, knowledgeExamples } from './examples'
import { KnowledgeAgent } from './knowledge-agent'
import {
  useKnowledgeAction,
  useKnowledgeQuery,
  type KnowledgeScope,
} from './queries'
import type { KnowledgeBase, KnowledgeDocument } from './schemas'
import { SearchPanel } from './search-panel'
import { useSplitModes } from './use-split-modes'

export function BaseDetail(props: {
  scope: KnowledgeScope
  base: KnowledgeBase
  onChanged: () => void
  onDeleted: () => void
  onEdit: () => void
  onAskQuestion?: () => void
  onAskFromSearch?: (query: string) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const [view, setView] = useState<'documents' | 'upload' | 'document'>(
    props.base.document_count === 0 && props.scope.canWrite
      ? 'upload'
      : 'documents'
  )
  const [tab, setTab] = useState('documents')
  const [documentId, setDocumentId] = useState('')
  const [deleting, setDeleting] = useState(false)
  const modes = useSplitModes()
  const documents = useKnowledgeQuery(
    props.scope,
    ['documents', props.base.id],
    (signal) =>
      listKnowledgeDocuments(props.scope.workspaceId, props.base.id, signal)
  )
  const scope = {
    ...props.scope,
    enabled: props.scope.enabled && documents.live,
  }
  const hasDocuments = Boolean(documents.data?.items.length)
  const examples = examplesInLibrary(documents.data?.items)
  const deletion = useKnowledgeAction(
    scope,
    (_input: void, signal) =>
      deleteKnowledgeBase(
        props.scope.workspaceId,
        props.base,
        props.scope.session,
        signal
      ),
    props.onDeleted
  )
  const refresh = () => {
    void documents.refetch()
    props.onChanged()
  }
  const columns: StaticDataTableColumn<KnowledgeDocument>[] = [
    {
      id: 'name',
      header: t('Document'),
      cell: (document) => (
        <Button
          variant='link'
          className='h-auto max-w-full justify-start px-0 text-left break-all whitespace-normal'
          disabled={!scope.canWrite || !scope.enabled}
          onClick={() => {
            setDocumentId(document.id)
            setView('document')
          }}
        >
          <FileText size={16} aria-hidden='true' />
          {document.name}
        </Button>
      ),
    },
    {
      id: 'strategy',
      header: t('Splitting strategy'),
      cell: (document) =>
        modes.find((mode) => mode.value === document.split_mode)?.label,
    },
    {
      id: 'chunks',
      header: t('Chunks'),
      cell: (document) => formatNumber(document.chunk_count, locale),
    },
    {
      id: 'status',
      header: t('Status'),
      cell: (document) => (
        <span>{t(document.status === 'ready' ? 'Ready' : 'Unavailable')}</span>
      ),
    },
  ]
  if (view === 'upload') {
    return (
      <DocumentUpload
        scope={scope}
        knowledgeId={props.base.id}
        importedHashes={documents.data?.items.map((item) => item.content_hash)}
        onCancel={() => setView('documents')}
        onUploaded={(document) => {
          setDocumentId(document.id)
          if (
            knowledgeExamples.some(
              (item) => item.hash === document.content_hash
            )
          ) {
            setTab('retrieval')
            setView('documents')
          } else {
            setView('document')
          }
          refresh()
        }}
      />
    )
  }
  if (view === 'document') {
    return (
      <DocumentDetail
        key={documentId}
        scope={scope}
        knowledgeId={props.base.id}
        documentId={documentId}
        onBack={() => setView('documents')}
        onTestRetrieval={() => {
          setTab('retrieval')
          setView('documents')
        }}
        onChanged={refresh}
        onAskQuestion={props.onAskQuestion}
      />
    )
  }
  return (
    <section className='knowledge-base-detail'>
      <div className='knowledge-section-heading'>
        <div>
          <h2 className='break-words'>{props.base.name}</h2>
          {props.base.description && (
            <p className='break-words whitespace-pre-wrap'>
              {props.base.description}
            </p>
          )}
          <p className='knowledge-hint'>
            {t('{{count}} documents', { count: props.base.document_count })} ·{' '}
            {t('{{count}} chunks', { count: props.base.chunk_count })}
          </p>
        </div>
        <div className='flex shrink-0 gap-1'>
          <Button
            variant='ghost'
            size='icon'
            aria-label={t('Edit knowledge base')}
            disabled={!scope.enabled || !scope.canWrite}
            onClick={props.onEdit}
          >
            <Pencil size={16} aria-hidden='true' />
          </Button>
          <Button
            variant='ghost'
            size='icon'
            aria-label={t('Delete knowledge base')}
            disabled={!scope.enabled || !scope.canWrite}
            onClick={() => setDeleting(true)}
          >
            <Trash2 size={16} aria-hidden='true' />
          </Button>
        </div>
      </div>
      {!scope.canWrite && (
        <p className='knowledge-notice'>
          {t(
            'Your workspace role can view document metadata. An administrator or developer role is required to read source content, import documents and test retrieval.'
          )}
        </p>
      )}
      <Tabs value={tab} onValueChange={(value) => setTab(value)}>
        <TabsList variant='line'>
          <TabsTrigger value='documents'>{t('Documents')}</TabsTrigger>
          <TabsTrigger value='retrieval' disabled={!scope.canWrite}>
            {t('Test retrieval')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value='documents'>
          <div className='knowledge-section-heading'>
            <h3>{t('Source documents')}</h3>
            <div className='flex flex-wrap gap-2'>
              {props.onAskQuestion &&
                scope.canWrite &&
                props.base.chunk_count > 0 && (
                  <Button
                    disabled={!scope.enabled}
                    onClick={props.onAskQuestion}
                  >
                    <MessageSquare size={16} aria-hidden='true' />
                    {t('Ask a question')}
                  </Button>
                )}
              {hasDocuments && (
                <Button
                  variant='outline'
                  disabled={!scope.enabled || !scope.canWrite}
                  onClick={() => setView('upload')}
                >
                  <FileUp size={16} aria-hidden='true' />
                  {t('Upload document')}
                </Button>
              )}
            </div>
          </div>
          {documents.isError && (
            <ErrorState
              title={t('Unable to load documents')}
              onRetry={() => void documents.refetch()}
            />
          )}
          {!documents.data && !documents.isError && <LoadingState />}
          {documents.data && (
            <StaticDataTable
              data={documents.data.items}
              columns={columns}
              getRowKey={(document) => document.id}
              tableProps={{ 'aria-label': t('Source documents') }}
              emptyContent={
                <EmptyState
                  className='min-h-64'
                  icon={FileText}
                  title={t('Add your first source')}
                  description={t(
                    'Upload a document to start asking questions about it.'
                  )}
                  action={
                    scope.canWrite ? (
                      <Button
                        disabled={!scope.enabled}
                        onClick={() => setView('upload')}
                      >
                        {t('Upload document')}
                      </Button>
                    ) : undefined
                  }
                />
              }
            />
          )}
        </TabsContent>
        <TabsContent value='retrieval'>
          {scope.canWrite && (
            <SearchPanel
              scope={scope}
              knowledgeId={props.base.id}
              hasSources={props.base.chunk_count > 0}
              onAddSource={() => setView('upload')}
              onAsk={props.onAskFromSearch}
              suggestions={examples.flatMap((example) => example.questions)}
              actions={(query) => (
                <KnowledgeAgent
                  scope={scope}
                  base={props.base}
                  question={query}
                  examples={examples}
                />
              )}
            />
          )}
        </TabsContent>
      </Tabs>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t('Delete knowledge base?')}
        desc={t(
          'All documents and chunks in this knowledge base will be removed. Agents and workflows using it will no longer be able to retrieve from it.'
        )}
        destructive
        confirmText={t('Delete knowledge base')}
        disabled={!scope.enabled || !scope.canWrite}
        isLoading={deletion.isPending}
        handleConfirm={() => deletion.mutate()}
      />
    </section>
  )
}
