import { Link } from '@tanstack/react-router'
import { ExternalLink, RefreshCw, Search } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button, buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  FieldDescription,
  FieldError,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Toggle } from '@/components/ui/toggle'
import { listKnowledgeBases } from '@/features/knowledge/api'
import { useKnowledgeQuery } from '@/features/knowledge/queries'
import type { KnowledgeBase } from '@/features/knowledge/schemas'
import { SearchPanel } from '@/features/knowledge/search-panel'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

import type { WorkspaceWriteSession } from '../../lib/workspace-write-transport'
import { agentEditorFormSchema } from '../form'
import { agentKnowledgeBaseIdSchema } from '../schemas'

import '@/features/knowledge/knowledge.css'

type KnowledgeFieldProps = {
  workspaceId: string
  session: WorkspaceWriteSession
  value: string[]
  verified: boolean
  disabled: boolean
  invalid: boolean
  onAccessLost: () => void
  onChange: (value: string[]) => void
}

export function AgentKnowledgeField(props: KnowledgeFieldProps) {
  const { t } = useTranslation()
  const scope = {
    workspaceId: props.workspaceId,
    session: props.session,
    enabled: props.verified,
    canWrite: props.verified && !props.disabled,
    onDenied: props.onAccessLost,
  }
  const query = useKnowledgeQuery(scope, ['bases'], (signal) =>
    listKnowledgeBases(props.workspaceId, signal)
  )
  const bases = query.live ? (query.data?.items ?? []) : []
  const selected = props.value.flatMap(
    (id) => bases.find((base) => base.id === id) ?? []
  )
  const canTest =
    scope.canWrite &&
    !props.invalid &&
    agentEditorFormSchema.shape.knowledgeBaseIds.safeParse(props.value)
      .success &&
    selected.length === props.value.length &&
    selected.some((base) => base.chunk_count > 0)
  return (
    <FieldSet className='min-w-0 gap-3'>
      <FieldLegend className='sr-only'>{t('Knowledge bases')}</FieldLegend>
      <FieldDescription>
        {t(
          'Select up to four knowledge bases in this workspace. The Agent searches them when answering. Publish the Agent to apply changes.'
        )}
      </FieldDescription>
      {query.isError && (
        <ErrorState
          className='min-h-0'
          title={t('Unable to load knowledge bases')}
          onRetry={scope.canWrite ? () => void query.refetch() : undefined}
        />
      )}
      {!query.live && !query.isError && (
        <LoadingState
          inline
          size='sm'
          message={t('Loading knowledge bases...')}
        />
      )}
      {query.live && (
        <>
          <div className='flex flex-wrap items-center gap-2'>
            {canTest && (
              <Dialog
                key={`${props.workspaceId}:${props.value.join(',')}`}
                title={t('Test retrieval')}
                contentClassName='agent-studio shadow-xl'
                trigger={
                  <Button type='button' variant='outline' size='sm'>
                    <Search aria-hidden='true' />
                    {t('Test retrieval')}
                  </Button>
                }
              >
                {/* Portal events still bubble through React to the editor form. */}
                <div onSubmit={(event) => event.stopPropagation()}>
                  <SearchPanel scope={scope} agentBases={selected} />
                </div>
              </Dialog>
            )}
            <Link
              className={buttonVariants({ variant: 'link', size: 'sm' })}
              to='/knowledge'
              search={{ workspace_id: props.workspaceId }}
              target='_blank'
              rel='noopener noreferrer'
            >
              {t('Manage knowledge bases')}
              <ExternalLink aria-hidden='true' />
            </Link>
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              disabled={props.disabled}
              aria-label={t('Refresh knowledge bases')}
              onClick={() => void query.refetch()}
            >
              <RefreshCw aria-hidden='true' />
            </Button>
          </div>
          <KnowledgeChoices
            bases={bases}
            workspaceId={props.workspaceId}
            value={props.value}
            disabled={props.disabled}
            onChange={props.onChange}
          />
        </>
      )}
      {props.invalid && (
        <FieldError>
          {t('Select up to four available knowledge bases.')}
        </FieldError>
      )}
    </FieldSet>
  )
}

function KnowledgeChoices(
  props: Pick<
    KnowledgeFieldProps,
    'workspaceId' | 'value' | 'disabled' | 'onChange'
  > & { bases: KnowledgeBase[] }
) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const id = useId()
  const [filter, setFilter] = useState('')
  const [limitToSelection, setSelectedOnly] = useState(false)
  const selectedOnly = limitToSelection && props.value.length > 0
  const unavailable = props.value.filter(
    (value) => !props.bases.some((base) => base.id === value)
  )
  const term = filter.trim().toLowerCase()
  const matches = props.bases.filter(
    (base) =>
      (!selectedOnly || props.value.includes(base.id)) &&
      [base.name, base.description].some((text) =>
        text.toLowerCase().includes(term)
      )
  )
  if (!props.bases.length && !unavailable.length) {
    return (
      <EmptyState
        className='min-h-0'
        title={t(
          'Create a knowledge base and upload documents in Data and knowledge first.'
        )}
      />
    )
  }
  const remove = (value: string) => {
    if (props.value.length === 1) setSelectedOnly(false)
    props.onChange(props.value.filter((current) => current !== value))
  }
  return (
    <>
      <div className='flex flex-wrap items-center gap-2'>
        {props.bases.length > 1 && (
          <Input
            type='search'
            className='h-9 flex-[1_1_10rem]'
            aria-label={t('Search knowledge bases')}
            placeholder={t('Search')}
            autoComplete='off'
            value={filter}
            disabled={props.disabled}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
              }
            }}
          />
        )}
        {props.bases.length > 4 && (
          <Toggle
            type='button'
            size='sm'
            variant='outline'
            pressed={selectedOnly}
            onPressedChange={setSelectedOnly}
            disabled={props.disabled || !props.value.length}
          >
            {t('Selected only')}
          </Toggle>
        )}
        <span
          role='status'
          className='text-muted-foreground text-xs tabular-nums'
        >
          {t('{{selected}} / 4 selected', {
            selected: formatNumber(props.value.length, locale),
          })}
        </span>
      </div>
      <div className='max-h-64 divide-y overflow-y-auto rounded-lg border'>
        {unavailable.map((value) => (
          <label
            key={value}
            className='text-destructive flex items-start gap-3 p-3 text-sm'
          >
            <Checkbox
              checked
              disabled={props.disabled}
              onCheckedChange={() => remove(value)}
            />
            <span className='[overflow-wrap:anywhere]'>
              {t('Knowledge base unavailable (ID: {{id}})', { id: value })}
            </span>
          </label>
        ))}
        {matches.map((base) => {
          const selected = props.value.includes(base.id)
          const supported = agentKnowledgeBaseIdSchema.safeParse(
            base.id
          ).success
          const disabled =
            props.disabled ||
            (!selected && (!supported || props.value.length >= 4))
          let detail = t('No searchable passages yet')
          if (!supported) detail = t('This knowledge base cannot be selected.')
          else if (base.chunk_count > 0) {
            detail = t('{{documents}} documents · {{chunks}} chunks', {
              documents: formatNumber(base.document_count, locale),
              chunks: formatNumber(base.chunk_count, locale),
            })
          }
          return (
            <div
              key={base.id}
              className={cn(
                'flex items-center gap-1 px-3',
                selected && 'bg-primary/5'
              )}
            >
              <label
                className={cn(
                  'flex min-w-0 flex-1 items-start gap-3 py-3 text-sm',
                  disabled ? 'opacity-70' : 'cursor-pointer'
                )}
              >
                <Checkbox
                  className='mt-0.5'
                  checked={selected}
                  disabled={disabled}
                  aria-labelledby={`${id}-name-${base.id}`}
                  aria-describedby={`${id}-meta-${base.id}`}
                  onCheckedChange={(checked) => {
                    if (checked) props.onChange([...props.value, base.id])
                    else remove(base.id)
                  }}
                />
                <span className='min-w-0 [overflow-wrap:anywhere]'>
                  <span id={`${id}-name-${base.id}`} className='font-medium'>
                    {base.name}
                  </span>
                  <span
                    id={`${id}-meta-${base.id}`}
                    className='text-muted-foreground mt-1 block text-xs'
                  >
                    {detail}
                  </span>
                </span>
              </label>
              <Link
                className={buttonVariants({ variant: 'ghost', size: 'icon' })}
                to='/knowledge'
                search={{
                  workspace_id: props.workspaceId,
                  knowledge_id: base.id,
                }}
                target='_blank'
                rel='noopener noreferrer'
                aria-label={t('Open {{name}} in a new tab', {
                  name: base.name,
                })}
                title={t('Open this knowledge base')}
              >
                <ExternalLink aria-hidden='true' />
              </Link>
            </div>
          )
        })}
        {!matches.length && term && (
          <p role='status' className='text-muted-foreground p-3 text-sm'>
            {t('No knowledge bases match this search.')}
          </p>
        )}
      </div>
    </>
  )
}
