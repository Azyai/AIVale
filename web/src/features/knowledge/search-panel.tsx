import { zodResolver } from '@hookform/resolvers/zod'
import { Search } from 'lucide-react'
import { useId, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'

import { EmptyState } from '@/components/empty-state'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'

import { searchKnowledge } from './api'
import { ChunkList } from './chunk-list'
import { useKnowledgeAction, type KnowledgeScope } from './queries'
import type { KnowledgeSearchResult } from './schemas'

const searchSchema = z.object({
  query: z
    .string()
    .trim()
    .min(1)
    .refine((value) => new TextEncoder().encode(value).length <= 2000),
  top_k: z.number().int().min(1).max(8),
})
type SearchInput = z.infer<typeof searchSchema>
export function SearchPanel(props: {
  scope: KnowledgeScope
  knowledgeId: string
}) {
  const { t } = useTranslation()
  const id = useId()
  const [result, setResult] = useState<
    KnowledgeSearchResult & { query: string }
  >()
  const form = useForm<SearchInput>({
    resolver: zodResolver(searchSchema),
    defaultValues: { query: '', top_k: 5 },
  })
  const mutation = useKnowledgeAction(
    props.scope,
    (values: SearchInput, signal) =>
      searchKnowledge(
        props.scope.workspaceId,
        props.knowledgeId,
        values.query,
        values.top_k,
        props.scope.session,
        signal
      ),
    (data) => setResult({ ...data, query: form.getValues('query') })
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
  return (
    <section className='knowledge-search' aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t('Test retrieval')}</h2>
      <p className='knowledge-description'>
        {t(
          'Check which source passages the knowledge chat, Agents and workflows can retrieve.'
        )}
      </p>
      <form
        className='knowledge-search-form'
        onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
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
        <Field>
          <FieldLabel htmlFor={`${id}-top`}>{t('Maximum results')}</FieldLabel>
          <NativeSelect
            id={`${id}-top`}
            disabled={disabled}
            {...form.register('top_k', { valueAsNumber: true })}
          >
            {[1, 3, 5, 8].map((n) => (
              <NativeSelectOption key={n} value={n}>
                {n}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Button type='submit' disabled={disabled}>
          <Search size={16} aria-hidden='true' />
          {t(mutation.isPending ? 'Searching...' : 'Search')}
        </Button>
      </form>
      {mutation.isError && (
        <p role='alert' className='knowledge-hint'>
          {t('Retrieval failed. Check your connection and try again.')}
        </p>
      )}
      {result && (
        <div aria-live='polite'>
          <h3 className='mt-8 mb-4'>
            {t('Results for “{{query}}”', { query: result.query })}
          </h3>
          <p className='knowledge-description'>{retrievalLabel}</p>
          {result.hits.length ? (
            <ChunkList chunks={result.hits} showSource />
          ) : (
            <EmptyState
              icon={Search}
              className='min-h-44'
              title={t('No matching passages')}
              description={t(
                'Try words used in your source documents, or import a relevant document.'
              )}
            />
          )}
        </div>
      )}
    </section>
  )
}
