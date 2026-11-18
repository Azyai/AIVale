import { randomUUID } from '@/lib/random-id'
import { zodResolver } from '@hookform/resolvers/zod'
import { FileUp } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { EmptyState } from '@/components/empty-state'
import { Button } from '@/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'

import { previewKnowledgeDocument, uploadKnowledgeDocument } from './api'
import { ChunkList } from './chunk-list'
import { useKnowledgeAction, type KnowledgeScope } from './queries'
import {
  defaultSplitOptions,
  knowledgeFileProblem,
  splitOptionsSchema,
  type KnowledgeDocument,
  type KnowledgePreview,
  type SplitOptions,
} from './schemas'
import { SplitFields } from './split-fields'

export function DocumentUpload(props: {
  scope: KnowledgeScope
  knowledgeId: string
  onUploaded: (document: KnowledgeDocument) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const form = useForm<SplitOptions>({
    resolver: zodResolver(splitOptionsSchema),
    defaultValues: defaultSplitOptions,
  })
  const [file, setFile] = useState<File>()
  const [problem, setProblem] = useState<string>()
  const [preview, setPreview] = useState<{
    data: KnowledgePreview
    options: string
    file: File
  }>()
  const uploadKey = useRef(randomUUID())
  const previewMutation = useKnowledgeAction(
    props.scope,
    (values: SplitOptions, signal) => {
      if (!file) throw new Error('Choose a document')
      return previewKnowledgeDocument(
        props.scope.workspaceId,
        props.knowledgeId,
        file,
        values,
        props.scope.session,
        signal
      )
    },
    (data) => {
      if (file) {
        setPreview({ data, options: JSON.stringify(form.getValues()), file })
        uploadKey.current = randomUUID()
      }
    }
  )
  const uploadMutation = useKnowledgeAction(
    props.scope,
    (values: SplitOptions, signal) => {
      if (!file) throw new Error('Choose a document')
      return uploadKnowledgeDocument(
        props.scope.workspaceId,
        props.knowledgeId,
        file,
        values,
        uploadKey.current,
        props.scope.session,
        signal
      )
    },
    (data) => {
      toast.success(t('Document imported'))
      props.onUploaded(data.document)
    }
  )
  const values = form.watch()
  const previewCurrent =
    preview !== undefined &&
    preview.file === file &&
    preview.options === JSON.stringify(values)
  const busy = previewMutation.isPending || uploadMutation.isPending
  const disabled = !props.scope.enabled || !props.scope.canWrite || busy
  return (
    <section className='knowledge-upload' aria-labelledby={`${id}-title`}>
      <div className='knowledge-section-heading'>
        <div>
          <h2 id={`${id}-title`}>{t('Upload document')}</h2>
          <p>
            {t(
              'Choose a strategy, inspect the chunks, then import your source.'
            )}
          </p>
        </div>
        <Button variant='ghost' disabled={busy} onClick={props.onCancel}>
          {t('Back to documents')}
        </Button>
      </div>
      <div className='knowledge-upload-layout'>
        <form
          className='grid content-start gap-6'
          onSubmit={form.handleSubmit((input) => {
            if (!file) {
              setProblem('Choose a document to continue.')
              return
            }
            previewMutation.mutate(input)
          })}
        >
          <Field>
            <FieldLabel htmlFor={`${id}-file`}>
              {t('Source document')}
            </FieldLabel>
            <Input
              id={`${id}-file`}
              type='file'
              accept='.txt,.md,.markdown,.docx'
              disabled={disabled}
              onChange={(event) => {
                const next = event.target.files?.[0]
                const error = next ? knowledgeFileProblem(next) : undefined
                setProblem(error)
                setFile(error ? undefined : next)
                setPreview(undefined)
                uploadKey.current = randomUUID()
              }}
              aria-invalid={Boolean(problem)}
              aria-describedby={`${id}-file-help`}
            />
            <FieldDescription id={`${id}-file-help`}>
              {t(
                'TXT, Markdown or DOCX · Up to 5 MiB per file and 1 MiB of extracted text. Scanned documents and PDFs are not supported.'
              )}
            </FieldDescription>
            {problem && <FieldError>{t(problem)}</FieldError>}
          </Field>
          <SplitFields form={form} disabled={disabled} />
          <p className='knowledge-hint'>
            {t(
              'Sizes are measured in characters. Each document supports up to 250 chunks; increase chunk size if the preview exceeds this limit.'
            )}
          </p>
          <div className='flex flex-wrap gap-2'>
            <Button
              type='submit'
              variant='outline'
              disabled={disabled || !file}
            >
              {t(
                previewMutation.isPending
                  ? 'Preparing preview...'
                  : 'Preview chunks'
              )}
            </Button>
            <Button
              type='button'
              disabled={disabled || !previewCurrent}
              onClick={() =>
                void form.handleSubmit((input) =>
                  uploadMutation.mutate(input)
                )()
              }
            >
              <FileUp size={16} aria-hidden='true' />
              {t(uploadMutation.isPending ? 'Importing...' : 'Import document')}
            </Button>
          </div>
          {!previewCurrent && preview && (
            <p role='status' className='knowledge-hint'>
              {t('Splitting settings changed. Preview again before importing.')}
            </p>
          )}
        </form>
        <div
          className='knowledge-preview'
          aria-live='polite'
          aria-busy={previewMutation.isPending}
        >
          {previewCurrent ? (
            <>
              <div className='knowledge-section-heading'>
                <h3>{t('Chunk preview')}</h3>
                <span>
                  {t('{{count}} chunks', { count: preview.data.chunk_count })}
                </span>
              </div>
              <ChunkList chunks={preview.data.chunks} />
            </>
          ) : (
            <EmptyState
              icon={FileUp}
              className='min-h-64'
              title={t('Preview before importing')}
              description={t(
                'Inspect how headings, questions and surrounding context will be kept in the knowledge base.'
              )}
            />
          )}
        </div>
      </div>
    </section>
  )
}
