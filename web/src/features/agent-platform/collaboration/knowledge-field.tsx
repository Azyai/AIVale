import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Combobox } from '@/components/ui/combobox'
import { Field, FieldLabel } from '@/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { listKnowledgeBases } from '@/features/knowledge/api'
import { useKnowledgeQuery } from '@/features/knowledge/queries'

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
  const query = useKnowledgeQuery(
    {
      workspaceId: props.workspaceId,
      session: props.session,
      enabled: !props.disabled,
      canWrite: !props.disabled,
      onDenied: props.onAccessLost,
    },
    ['bases'],
    (signal) => listKnowledgeBases(props.workspaceId, signal)
  )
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
          onValueChange={(value) =>
            props.onChange({ knowledge_base_id: value ?? undefined })
          }
          disabled={props.disabled || !query.live}
          placeholder={t('Choose a knowledge base')}
          className='w-full'
        />
      </Field>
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
          'Searches the latest documents by keyword and returns source excerpts for the next Agent. Each run preserves its retrieved sources. No model quota is used for retrieval.'
        )}
      </p>
    </div>
  )
}
