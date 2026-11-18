import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  FieldDescription,
  FieldError,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import { listKnowledgeBases } from '@/features/knowledge/api'
import { useKnowledgeQuery } from '@/features/knowledge/queries'

import type { WorkspaceWriteSession } from '../../lib/workspace-write-transport'
import { agentKnowledgeBaseIdSchema } from '../schemas'

export function AgentKnowledgeField(props: {
  workspaceId: string
  session: WorkspaceWriteSession
  value: string[]
  verified: boolean
  disabled: boolean
  invalid: boolean
  onAccessLost: () => void
  onChange: (value: string[]) => void
}) {
  const { t } = useTranslation()
  const query = useKnowledgeQuery(
    {
      workspaceId: props.workspaceId,
      session: props.session,
      enabled: props.verified,
      canWrite: props.verified,
      onDenied: props.onAccessLost,
    },
    ['bases'],
    (signal) => listKnowledgeBases(props.workspaceId, signal)
  )
  const bases = query.live ? (query.data?.items ?? []) : []
  const unavailable = query.live
    ? props.value.filter((id) => !bases.some((base) => base.id === id))
    : []
  return (
    <FieldSet>
      <FieldLegend>{t('Knowledge bases')}</FieldLegend>
      <FieldDescription>
        {t(
          'Select up to four knowledge bases in this workspace. The Agent searches them when answering. Publish the Agent to apply changes.'
        )}
      </FieldDescription>
      {query.isError && (
        <div className='space-y-2'>
          <p role='alert' className='text-destructive text-sm'>
            {t('Unable to load knowledge bases')}
          </p>
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={() => void query.refetch()}
          >
            {t('Retry')}
          </Button>
        </div>
      )}
      {!query.live && !query.isError && (
        <p role='status' className='text-muted-foreground text-sm'>
          {t('Loading knowledge bases...')}
        </p>
      )}
      {query.live && !bases.length && !unavailable.length && (
        <p className='text-muted-foreground text-sm'>
          {t(
            'Create a knowledge base and upload documents in Data and knowledge first.'
          )}
        </p>
      )}
      {query.live && (bases.length > 0 || unavailable.length > 0) && (
        <div className='max-h-64 space-y-3 overflow-y-auto rounded-md border p-4'>
          {bases.map((base) => {
            const selected = props.value.includes(base.id)
            const supported = agentKnowledgeBaseIdSchema.safeParse(
              base.id
            ).success
            return (
              <label key={base.id} className='flex items-start gap-3 text-sm'>
                <Checkbox
                  checked={selected}
                  disabled={
                    props.disabled ||
                    (!selected && (!supported || props.value.length >= 4))
                  }
                  onCheckedChange={(checked) =>
                    props.onChange(
                      checked
                        ? [...props.value, base.id]
                        : props.value.filter((id) => id !== base.id)
                    )
                  }
                />
                <span className='min-w-0 break-words'>
                  {base.name}
                  {!supported && (
                    <span className='text-muted-foreground block text-xs'>
                      {t('This knowledge base cannot be selected.')}
                    </span>
                  )}
                </span>
              </label>
            )
          })}
          {unavailable.map((id) => (
            <label key={id} className='flex items-start gap-3 text-sm'>
              <Checkbox
                checked
                disabled={props.disabled}
                onCheckedChange={() =>
                  props.onChange(props.value.filter((value) => value !== id))
                }
              />
              <span className='text-destructive break-words'>
                {t('Knowledge base unavailable (ID: {{id}})', { id })}
              </span>
            </label>
          ))}
        </div>
      )}
      {props.invalid && (
        <FieldError>
          {t('Select up to four available knowledge bases.')}
        </FieldError>
      )}
    </FieldSet>
  )
}
