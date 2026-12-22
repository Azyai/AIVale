import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Button, buttonVariants } from '@/components/ui/button'
import { Combobox } from '@/components/ui/combobox'
import { Field, FieldLabel } from '@/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { listKnowledgeBases } from '@/features/knowledge/api'
import { useKnowledgeQuery } from '@/features/knowledge/queries'

import '@/features/knowledge/knowledge.css'
import { SearchPanel } from '@/features/knowledge/search-panel'

import type { WorkspaceWriteSession } from '../lib/workspace-write-transport'
import type { WorkflowNode } from './api'

export function WorkflowKnowledgeField(props: {
  node: WorkflowNode
  workspaceId: string
  session: WorkspaceWriteSession
  disabled: boolean
  onAccessLost: () => void
  onChange: (changes: Partial<WorkflowNode>) => void
}) {
  const { t } = useTranslation()
  const [testing, setTesting] = useState(false)
  const scope = {
    workspaceId: props.workspaceId,
    session: props.session,
    enabled: !props.disabled,
    canWrite: !props.disabled,
    onDenied: props.onAccessLost,
  }
  const query = useKnowledgeQuery(scope, ['bases'], (signal) =>
    listKnowledgeBases(props.workspaceId, signal)
  )
  const base = query.live
    ? query.data?.items.find((item) => item.id === props.node.knowledge_base_id)
    : undefined
  const options =
    query.data?.items.map((base) => ({ value: base.id, label: base.name })) ??
    []
  return (
    <div className='space-y-4'>
      <Field>
        <FieldLabel htmlFor='workflow-knowledge'>
          {t('Knowledge base')}
        </FieldLabel>
        <Combobox
          id='workflow-knowledge'
          options={options}
          value={props.node.knowledge_base_id ?? ''}
          onValueChange={(value) => {
            setTesting(false)
            props.onChange({ knowledge_base_id: value ?? undefined })
          }}
          disabled={props.disabled || !query.live}
          placeholder={t('Choose a knowledge base')}
          className='w-full'
        />
      </Field>
      {base && (
        <div className='space-y-2'>
          <p className='text-muted-foreground text-sm'>
            {base.chunk_count > 0
              ? t('{{count}} chunks', { count: base.chunk_count })
              : t(
                  'This knowledge base has no searchable passages. Add a document to start retrieving sources.'
                )}
          </p>
          <div className='flex flex-wrap items-center gap-2'>
            {base.chunk_count > 0 && (
              <Button
                type='button'
                variant='outline'
                size='sm'
                onClick={() => setTesting(true)}
              >
                {t('Test retrieval')}
              </Button>
            )}
            <Link
              className={buttonVariants({ variant: 'link', size: 'sm' })}
              to='/knowledge'
              search={{
                workspace_id: props.workspaceId,
                knowledge_id: base.id,
              }}
              target='_blank'
              rel='noopener noreferrer'
            >
              {t('Open this knowledge base')}
            </Link>
          </div>
          {testing && (
            <Dialog
              open
              onOpenChange={setTesting}
              title={base.name}
              contentClassName='sm:max-w-2xl'
            >
              <SearchPanel
                key={`${props.workspaceId}:${base.id}`}
                scope={scope}
                knowledgeId={base.id}
                hasSources={base.chunk_count > 0}
                initialTopK={props.node.knowledge_top_k ?? 4}
              />
            </Dialog>
          )}
        </div>
      )}
      {query.isError && (
        <Button
          variant='outline'
          size='sm'
          onClick={() => void query.refetch()}
        >
          {t('Retry')}
        </Button>
      )}
      {query.live && !options.length && (
        <p className='text-muted-foreground text-sm'>
          {t(
            'Create a knowledge base and upload documents in Data and knowledge first.'
          )}
        </p>
      )}
      <Field>
        <FieldLabel htmlFor='knowledge-top-k'>
          {t('Maximum retrieved chunks')}
        </FieldLabel>
        <NativeSelect
          id='knowledge-top-k'
          value={props.node.knowledge_top_k ?? 4}
          disabled={props.disabled}
          onChange={(event) =>
            props.onChange({ knowledge_top_k: Number(event.target.value) })
          }
        >
          {[1, 2, 3, 4, 5, 6, 7, 8].map((value) => (
            <NativeSelectOption key={value} value={value}>
              {value}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <p className='text-muted-foreground text-sm'>
        {t(
          'Searches the latest documents and passes source excerpts to the next Agent. Each run preserves its retrieved sources.'
        )}
      </p>
    </div>
  )
}
