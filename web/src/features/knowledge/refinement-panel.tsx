import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Combobox } from '@/components/ui/combobox'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { listAgents } from '@/features/agent-platform/agents/api'

import { useKnowledgeQuery, type KnowledgeScope } from './queries'
import {
  prepareRefinement,
  type RefinementPlan,
  type RefinementPurpose,
} from './refinement'
import { KnowledgeRefinementRun } from './refinement-run'
import type { KnowledgeChunk, KnowledgeDocument } from './schemas'

export function KnowledgeRefinementPanel(props: {
  workspaceId: string
  knowledgeBaseId: string
  document: KnowledgeDocument
  chunks: KnowledgeChunk[]
  scope: KnowledgeScope
  onImported: () => void
}) {
  const { t } = useTranslation()
  const [purpose, setPurpose] = useState<RefinementPurpose>('summary')
  const [search, setSearch] = useState('')
  const [agentId, setAgentId] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [plan, setPlan] = useState<RefinementPlan>()
  const agents = useKnowledgeQuery(
    props.scope,
    ['refinement-agents', search],
    (signal) =>
      listAgents(
        props.workspaceId,
        {
          page: 1,
          page_size: 100,
          sort: 'id:asc',
          status: 'active',
          tag: '',
          q: search,
        },
        signal
      )
  )
  const published =
    agents.data?.items.filter((agent) => agent.current_version_id) ?? []
  const chosen = published.find((agent) => agent.id === agentId)
  const candidate = chosen
    ? prepareRefinement(
        props.document,
        props.chunks.filter((chunk) => selected.includes(chunk.id)),
        purpose,
        chosen
      )
    : undefined
  const disabled =
    !props.scope.canWrite || !props.scope.enabled || Boolean(plan)
  return (
    <section
      className='space-y-4 border-t pt-6'
      aria-label={t('AI knowledge refinement')}
    >
      <div>
        <h3 className='font-semibold'>{t('AI knowledge refinement')}</h3>
        <p className='text-muted-foreground mt-1 text-sm'>
          {t(
            'Choose up to 8 source chunks and a published Agent. Review the generated result before adding it as a derived document. Model usage is billed through the selected AIToken Key.'
          )}
        </p>
      </div>
      <div className='grid gap-4 sm:grid-cols-2'>
        <Field>
          <FieldLabel htmlFor='refinement-purpose'>
            {t('Refinement method')}
          </FieldLabel>
          <NativeSelect
            id='refinement-purpose'
            value={purpose}
            disabled={disabled}
            onChange={(event) =>
              setPurpose(event.target.value as RefinementPurpose)
            }
          >
            <NativeSelectOption value='summary'>
              {t('Summary and key facts')}
            </NativeSelectOption>
            <NativeSelectOption value='qa'>
              {t('Generate question-answer pairs')}
            </NativeSelectOption>
            <NativeSelectOption value='features'>
              {t('Functional requirements breakdown')}
            </NativeSelectOption>
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor='refinement-agent'>
            {t('Published Agent')}
          </FieldLabel>
          <Combobox
            id='refinement-agent'
            options={published.map((agent) => ({
              value: agent.id,
              label: agent.name,
            }))}
            value={agentId}
            onValueChange={(value) => setAgentId(value ?? '')}
            disabled={disabled || agents.isFetching}
            placeholder={t('Choose a published Agent')}
            className='w-full'
          />
          <Input
            aria-label={t('Search Agents')}
            value={search}
            disabled={disabled}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('Search Agents')}
          />
        </Field>
      </div>
      {agents.isError && (
        <Button
          variant='outline'
          size='sm'
          onClick={() => void agents.refetch()}
        >
          {t('Retry')}
        </Button>
      )}
      {agents.live && !published.length && (
        <p className='text-muted-foreground text-sm'>
          {t(
            'Create and publish an Agent in Agent Studio to refine knowledge.'
          )}
        </p>
      )}
      <fieldset disabled={disabled} className='space-y-2'>
        <legend className='mb-2 text-sm font-medium'>
          {t('Source chunks')}
        </legend>
        <div className='max-h-64 overflow-y-auto rounded-md border'>
          {props.chunks.map((chunk) => (
            <label
              key={chunk.id}
              className='flex min-h-11 cursor-pointer items-start gap-3 border-b px-3 py-2 last:border-b-0'
            >
              <Checkbox
                checked={selected.includes(chunk.id)}
                disabled={
                  disabled ||
                  (!selected.includes(chunk.id) && selected.length >= 8)
                }
                onCheckedChange={(checked) =>
                  setSelected((current) =>
                    checked
                      ? [...current, chunk.id]
                      : current.filter((id) => id !== chunk.id)
                  )
                }
              />
              <span className='min-w-0 text-sm'>
                <span className='font-medium'>
                  #{chunk.ordinal} {chunk.heading}
                </span>
                <span className='text-muted-foreground mt-1 line-clamp-2 block break-words'>
                  {chunk.content}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {!plan && (
        <>
          {selected.length > 0 && chosen && !candidate && (
            <p role='alert' className='text-destructive text-sm'>
              {t(
                'The selected excerpts exceed the run input limit. Select fewer chunks.'
              )}
            </p>
          )}
          <Button
            disabled={disabled || !candidate || !agents.live}
            onClick={() => setPlan(candidate)}
          >
            {t('Prepare refinement')}
          </Button>
        </>
      )}
      {plan && (
        <KnowledgeRefinementRun
          scope={props.scope}
          knowledgeBaseId={props.knowledgeBaseId}
          document={props.document}
          plan={plan}
          onImported={props.onImported}
          onReset={() => setPlan(undefined)}
        />
      )}
    </section>
  )
}
