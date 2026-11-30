import { zodResolver } from '@hookform/resolvers/zod'
import { ChevronDown, FileUp } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { randomUUID } from '@/lib/random-id'

import { previewKnowledgeDocument, uploadKnowledgeDocument } from './api'
import { ChunkList } from './chunk-list'
import { knowledgeErrorMessage } from './error-message'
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
  const [advanced, setAdvanced] = useState(false)
  const [preview, setPreview] = useState<{
    data: KnowledgePreview
    options: string
    file: File
  }>()
  const uploadKeys = useRef(new Map<string, string>())
  const previewMutation = useKnowledgeAction(
    props.scope,
    async (values: SplitOptions, signal) => {
      if (!file) throw new Error('Choose a document')
      const data = await previewKnowledgeDocument(
        props.scope.workspaceId,
        props.knowledgeId,
        file,
        values,
        props.scope.session,
        signal
      )
      return { data, options: JSON.stringify(values), file }
    },
    setPreview
  )
  const uploadMutation = useKnowledgeAction(
    props.scope,
    (values: SplitOptions, signal) => {
      if (!file) throw new Error('Choose a document')
      const options = JSON.stringify(values)
      const key = uploadKeys.current.get(options) ?? randomUUID()
      uploadKeys.current.set(options, key)
      return uploadKnowledgeDocument(
        props.scope.workspaceId,
        props.knowledgeId,
        file,
        values,
        key,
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
  const error = uploadMutation.error ?? previewMutation.error
  return (
    <section className='knowledge-upload' aria-labelledby={`${id}-title`}>
      <div className='knowledge-section-heading'>
        <div>
          <h2 id={`${id}-title`}>{t('Upload document')}</h2>
          <p>{t('Imported documents are indexed automatically.')}</p>
        </div>
        <Button variant='ghost' disabled={busy} onClick={props.onCancel}>
          {t('Back to documents')}
        </Button>
      </div>
      <div className={advanced ? 'knowledge-upload-layout' : undefined}>
        <form
          className='grid max-w-xl content-start gap-5'
          aria-busy={busy}
          noValidate
          onSubmit={form.handleSubmit(
            (input) => {
              if (disabled || !file) return
              previewMutation.reset()
              uploadMutation.mutate(input)
            },
            () => setAdvanced(true)
          )}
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
                uploadKeys.current.clear()
                previewMutation.reset()
                uploadMutation.reset()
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
          <Collapsible open={advanced} onOpenChange={setAdvanced}>
            <CollapsibleTrigger
              render={<Button variant='ghost' className='-ms-2' />}
              type='button'
              disabled={busy}
            >
              <ChevronDown
                className={advanced ? 'rotate-180' : undefined}
                aria-hidden='true'
              />
              {t('Splitting settings and preview')}
            </CollapsibleTrigger>
            <CollapsibleContent className='mt-3 space-y-4' keepMounted>
              <SplitFields form={form} disabled={disabled} />
              <p className='knowledge-hint'>
                {t(
                  'Each document supports up to 250 chunks. Increase the chunk size for longer documents.'
                )}
              </p>
              <Button
                type='button'
                variant='outline'
                disabled={disabled || !file}
                onClick={() =>
                  void form.handleSubmit((input) => {
                    uploadMutation.reset()
                    previewMutation.mutate(input)
                  })()
                }
              >
                {t(
                  previewMutation.isPending
                    ? 'Preparing preview...'
                    : 'Preview chunks'
                )}
              </Button>
            </CollapsibleContent>
          </Collapsible>
          <div>
            <Button type='submit' disabled={disabled || !file}>
              <FileUp size={16} aria-hidden='true' />
              {t(uploadMutation.isPending ? 'Importing...' : 'Import document')}
            </Button>
          </div>
          {error && (
            <p role='alert' className='text-destructive text-sm'>
              {t(knowledgeErrorMessage(error))}
            </p>
          )}
        </form>
        {advanced && (
          <div
            className='knowledge-preview'
            aria-live='polite'
            aria-busy={previewMutation.isPending}
          >
            {previewCurrent && preview ? (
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
              <p className='knowledge-hint'>
                {t(
                  preview
                    ? 'Settings changed. Preview again to see the updated chunks.'
                    : 'Preview chunks to see how the document will be split.'
                )}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
