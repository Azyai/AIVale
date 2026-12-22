import { zodResolver } from '@hookform/resolvers/zod'
import { ChevronDown, FileUp } from 'lucide-react'
import { useId, useMemo, useRef, useState } from 'react'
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
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { randomUUID } from '@/lib/random-id'

import { previewKnowledgeDocument, uploadKnowledgeDocument } from './api'
import { ChunkList } from './chunk-list'
import { knowledgeErrorMessage } from './error-message'
import { knowledgeExamples } from './examples'
import { PastedSourceFields } from './pasted-source'
import { useKnowledgeAction, type KnowledgeScope } from './queries'
import {
  defaultSplitOptions,
  knowledgeFileProblem,
  pastedSource,
  splitOptionsSchema,
  type KnowledgeDocument,
  type KnowledgePreview,
  type SplitOptions,
} from './schemas'
import { SplitFields } from './split-fields'

export function DocumentUpload(props: {
  scope: KnowledgeScope
  knowledgeId: string
  importedHashes?: string[]
  onUploaded: (document: KnowledgeDocument) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const form = useForm<SplitOptions>({
    resolver: zodResolver(splitOptionsSchema),
    defaultValues: defaultSplitOptions,
  })
  const [chosenFile, setChosenFile] = useState<File>()
  const [mode, setMode] = useState('file')
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const fallbackName = t('Pasted note')
  const pasted = useMemo(
    () => pastedSource(title.trim() || fallbackName, text),
    [title, fallbackName, text]
  )
  const [example, setExample] = useState(
    () =>
      knowledgeExamples.find(
        (item) => !props.importedHashes?.includes(item.hash)
      ) ?? knowledgeExamples[0]
  )
  const exampleFiles = useMemo(
    () =>
      new Map(
        knowledgeExamples.map((item) => [
          item.hash,
          new File([item.text], `${item.title}.md`, { type: 'text/markdown' }),
        ])
      ),
    []
  )
  const imported =
    mode === 'examples' && props.importedHashes?.includes(example.hash)
  let file = mode === 'file' ? chosenFile : pasted.file
  if (mode === 'examples') file = exampleFiles.get(example.hash)
  const [problem, setProblem] = useState<string>()
  const [advanced, setAdvanced] = useState(false)
  const [preview, setPreview] = useState<{
    data: KnowledgePreview
    options: string
    file: File
  }>()
  const uploadKeys = useRef(new WeakMap<File, Map<string, string>>())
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
      const keys = uploadKeys.current.get(file) ?? new Map<string, string>()
      const key = keys.get(options) ?? randomUUID()
      keys.set(options, key)
      uploadKeys.current.set(file, keys)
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
  function clearSourceStatus() {
    setPreview(undefined)
    previewMutation.reset()
    uploadMutation.reset()
  }
  return (
    <section className='knowledge-upload' aria-labelledby={`${id}-title`}>
      <div className='knowledge-section-heading'>
        <div>
          <h2 id={`${id}-title`}>{t('Add source documents')}</h2>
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
              if (disabled || !file || imported) return
              previewMutation.reset()
              uploadMutation.mutate(input)
            },
            () => setAdvanced(true)
          )}
        >
          <Tabs
            value={mode}
            onValueChange={(value) => {
              setMode(value)
              clearSourceStatus()
            }}
          >
            <TabsList
              aria-label={t('Source format')}
              className='mb-3 h-auto max-w-full flex-wrap'
            >
              <TabsTrigger value='file' disabled={disabled}>
                {t('Upload file')}
              </TabsTrigger>
              <TabsTrigger value='paste' disabled={disabled}>
                {t('Paste text')}
              </TabsTrigger>
              <TabsTrigger value='examples' disabled={disabled}>
                {t('Examples')}
              </TabsTrigger>
            </TabsList>
            <TabsContent value='file' keepMounted>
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
                    setChosenFile(error ? undefined : next)
                    clearSourceStatus()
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
            </TabsContent>
            <TabsContent value='paste'>
              <PastedSourceFields
                title={title}
                text={text}
                problem={pasted.problem}
                disabled={disabled}
                onTitle={(value) => {
                  setTitle(value)
                  clearSourceStatus()
                }}
                onText={(value) => {
                  setText(value)
                  clearSourceStatus()
                }}
              />
            </TabsContent>
            <TabsContent value='examples'>
              <Field>
                <FieldLabel htmlFor={`${id}-example`}>
                  {t('Example document')}
                </FieldLabel>
                <NativeSelect
                  id={`${id}-example`}
                  className='w-full min-w-0'
                  value={example.role}
                  disabled={disabled}
                  onChange={(event) => {
                    const item = knowledgeExamples.find(
                      (row) => row.role === event.target.value
                    )
                    if (item) setExample(item)
                    clearSourceStatus()
                  }}
                >
                  {knowledgeExamples.map((item) => (
                    <NativeSelectOption key={item.role} value={item.role}>
                      {item.title}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                <FieldDescription>
                  {t(
                    'These fictional documents are in Chinese. Import one to test retrieval with its sample questions.'
                  )}
                </FieldDescription>
                <div
                  className='bg-muted/50 max-h-52 overflow-y-auto rounded-md p-3 text-sm leading-6 whitespace-pre-wrap'
                  tabIndex={0}
                >
                  {example.text}
                </div>
                <div className='text-muted-foreground text-sm'>
                  {t('Sample questions')}
                </div>
                <ul className='list-disc space-y-1 ps-5 text-sm'>
                  {example.questions.map((question) => (
                    <li key={question}>{question}</li>
                  ))}
                </ul>
                {imported && (
                  <p role='status' className='text-sm'>
                    {t('This example is already in this knowledge base.')}
                  </p>
                )}
              </Field>
            </TabsContent>
          </Tabs>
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
            <Button type='submit' disabled={disabled || !file || imported}>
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
