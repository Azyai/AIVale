import { zodResolver } from '@hookform/resolvers/zod'
import { Search } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'

import { EmptyState } from '@/components/empty-state'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'

import { previewAgentRetrieval, searchKnowledge } from './api'
import { ChunkList } from './chunk-list'
import { ExampleQuestions } from './example-questions'
import { useKnowledgeAction, type KnowledgeScope } from './queries'
import type {
  KnowledgeBase,
  KnowledgeChunk,
  KnowledgeSearchResult,
} from './schemas'
import { SourceReader } from './source-reader'

const searchSchema = z.object({
  query: z
    .string()
    .trim()
    .min(1)
    .refine((value) => new TextEncoder().encode(value).length <= 2000),
  top_k: z.number().int().min(1).max(8),
})
type SearchInput = z.infer<typeof searchSchema>
type SearchPanelProps = {
  scope: KnowledgeScope
  hasSources?: boolean
  initialTopK?: number
  onAddSource?: () => void
  onAsk?: (query: string) => void
  actions?: (query: string) => ReactNode
  suggestions?: string[]
} & (
  | { knowledgeId: string; agentBases?: never }
  | { knowledgeId?: never; agentBases: KnowledgeBase[] }
)

export function SearchPanel(props: SearchPanelProps) {
  const { t } = useTranslation()
  const id = useId()
  const [source, setSource] = useState<KnowledgeChunk>()
  const [result, setResult] = useState<
    KnowledgeSearchResult & { query: string }
  >()
  const form = useForm<SearchInput>({
    resolver: zodResolver(searchSchema),
    defaultValues: {
      query: '',
      top_k: searchSchema.shape.top_k.safeParse(props.initialTopK).data ?? 5,
    },
  })
  const mutation = useKnowledgeAction(
    props.scope,
    async (values: SearchInput, signal) => {
      const { workspaceId, session } = props.scope
      const response = props.agentBases
        ? await previewAgentRetrieval(
            workspaceId,
            props.agentBases.map((base) => base.id),
            values.query,
            session,
            signal
          )
        : await searchKnowledge(
            workspaceId,
            props.knowledgeId,
            values.query,
            values.top_k,
            session,
            signal
          )
      return { ...response, query: values.query }
    },
    setResult
  )
  const disabled =
    !props.scope.enabled || !props.scope.canWrite || mutation.isPending
  let retrievalLabel = t('Keyword retrieval')
  if (result?.retrieval_degraded) {
    retrievalLabel = t(
      'Semantic retrieval is temporarily unavailable. Showing keyword results.'
    )
  } else if (result?.retrieval_mode === 'hybrid') {
    retrievalLabel = t('Keyword and semantic retrieval')
  }
  const addSource = props.onAddSource && props.scope.canWrite && (
    <Button variant='outline' disabled={disabled} onClick={props.onAddSource}>
      {t('Add source documents')}
    </Button>
  )
  if (props.hasSources === false) {
    return (
      <EmptyState
        icon={Search}
        title={t('Add a source to test retrieval')}
        description={t(
          'Import a file or paste a note, then search for a phrase it contains.'
        )}
        action={addSource}
      />
    )
  }
  return (
    <section
      className={props.agentBases ? 'min-w-0' : 'knowledge-search'}
      aria-label={t('Test retrieval')}
    >
      {props.agentBases ? (
        <div className='mb-4 space-y-2'>
          <p className='text-muted-foreground text-sm'>
            {t(
              'Preview up to four passages from the selected knowledge bases. This test does not save the draft or generate an answer.'
            )}
          </p>
          <ul className='flex flex-wrap gap-1.5'>
            {props.agentBases.map((base) => (
              <li
                key={base.id}
                className='bg-muted max-w-full rounded-md px-2 py-1 text-xs [overflow-wrap:anywhere]'
              >
                {base.name}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          <h2 id={`${id}-title`}>{t('Test retrieval')}</h2>
          <p className='knowledge-description'>
            {t(
              'Check which source passages the knowledge chat, Agents and workflows can retrieve.'
            )}
          </p>
        </>
      )}
      <form
        className='knowledge-search-form'
        onSubmit={form.handleSubmit((values) => {
          if (disabled) return
          setResult(undefined)
          mutation.mutate(values)
        })}
      >
        <Field data-invalid={Boolean(form.formState.errors.query)}>
          <FieldLabel htmlFor={`${id}-query`}>{t('Search query')}</FieldLabel>
          <Input
            id={`${id}-query`}
            placeholder={t(
              'Ask about a term, requirement or process in your documents'
            )}
            maxLength={2000}
            disabled={disabled}
            {...form.register('query')}
          />
          {form.formState.errors.query && (
            <FieldError>
              {t('Enter a search query up to 2,000 UTF-8 bytes.')}
            </FieldError>
          )}
        </Field>
        <Button type='submit' disabled={disabled}>
          <Search size={16} aria-hidden='true' />
          {t(mutation.isPending ? 'Searching...' : 'Search')}
        </Button>
        {!props.agentBases && (
          <details className='knowledge-search-options'>
            <summary>{t('Search options')}</summary>
            <Field>
              <FieldLabel htmlFor={`${id}-top`}>
                {t('Maximum results')}
              </FieldLabel>
              <NativeSelect
                id={`${id}-top`}
                disabled={disabled}
                {...form.register('top_k', { valueAsNumber: true })}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <NativeSelectOption key={n} value={n}>
                    {n}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          </details>
        )}
      </form>
      {props.suggestions && (
        <ExampleQuestions
          questions={props.suggestions}
          disabled={disabled}
          onChoose={(question) => {
            form.setValue('query', question, { shouldValidate: true })
            form.setFocus('query')
          }}
        />
      )}
      {mutation.isError && (
        <p role='alert' className='knowledge-hint'>
          {t('Retrieval failed. Check your connection and try again.')}
        </p>
      )}
      {result && props.scope.enabled && props.scope.canWrite && (
        <div aria-live='polite'>
          <h3 className='mt-8 mb-4 [overflow-wrap:anywhere]'>
            {t('Results for “{{query}}”', { query: result.query })}
          </h3>
          <p className='knowledge-description'>{retrievalLabel}</p>
          {result.hits.length ? (
            <>
              {(props.actions || props.onAsk) && (
                <div className='my-3 flex flex-wrap items-center gap-2'>
                  {props.onAsk && (
                    <Button
                      variant='outline'
                      disabled={disabled}
                      onClick={() => props.onAsk?.(result.query)}
                    >
                      {t('Continue in knowledge chat')}
                    </Button>
                  )}
                  {props.actions?.(result.query)}
                </div>
              )}
              <ChunkList
                chunks={result.hits}
                showSource
                knowledgeNames={
                  props.agentBases &&
                  new Map(props.agentBases.map((base) => [base.id, base.name]))
                }
                onOpenSource={setSource}
              />
            </>
          ) : (
            <EmptyState
              icon={Search}
              className='min-h-44'
              title={t('No matching passages')}
              description={t(
                'Try words used in your source documents, or import a relevant document.'
              )}
              action={
                <div className='flex flex-wrap justify-center gap-2'>
                  <Button
                    variant='outline'
                    disabled={disabled}
                    onClick={() =>
                      form.setFocus('query', { shouldSelect: true })
                    }
                  >
                    {t('Edit question')}
                  </Button>
                  {addSource}
                </div>
              }
            />
          )}
        </div>
      )}
      {source && (
        <SourceReader
          scope={props.scope}
          knowledgeId={props.knowledgeId ?? source.knowledge_base_id}
          source={source}
          onClose={() => setSource(undefined)}
        />
      )}
    </section>
  )
}
