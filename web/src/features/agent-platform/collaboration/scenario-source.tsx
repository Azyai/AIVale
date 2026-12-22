import { Link } from '@tanstack/react-router'
import { ExternalLink } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button, buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldLabel } from '@/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import type { KnowledgeBase } from '@/features/knowledge/schemas'

export function WorkflowScenarioSource(props: {
  workspaceId: string
  value?: string
  disabled: boolean
  failed: boolean
  loading: boolean
  bases: KnowledgeBase[]
  onChange: (knowledgeId?: string) => void
  onRefresh: () => void
}) {
  const id = useId()
  const { t } = useTranslation()
  const linked = props.value !== undefined
  let options: ReactNode
  if (props.failed) {
    options = (
      <ErrorState
        className='min-h-0'
        title={t('Unable to load knowledge bases')}
        onRetry={props.disabled ? undefined : props.onRefresh}
      />
    )
  } else if (props.loading) {
    options = (
      <LoadingState
        inline
        size='sm'
        message={t('Loading knowledge bases...')}
      />
    )
  } else if (!props.bases.length) {
    options = (
      <EmptyState
        className='min-h-0'
        title={t('No searchable passages yet')}
        action={
          <div className='flex flex-wrap justify-center gap-2'>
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
              size='sm'
              variant='outline'
              onClick={props.onRefresh}
              disabled={props.disabled}
            >
              {t('Refresh knowledge bases')}
            </Button>
          </div>
        }
      />
    )
  } else {
    options = (
      <>
        <FieldLabel htmlFor={id}>{t('Knowledge base')}</FieldLabel>
        <NativeSelect
          id={id}
          className='w-full'
          value={props.value}
          disabled={props.disabled}
          onChange={(event) => props.onChange(event.target.value)}
        >
          <NativeSelectOption value='' disabled>
            {t('Choose a knowledge base')}
          </NativeSelectOption>
          {props.bases.map((base) => (
            <NativeSelectOption key={base.id} value={base.id}>
              {base.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </>
    )
  }
  return (
    <>
      <Field orientation='horizontal' className='mt-4'>
        <Checkbox
          id={`${id}-linked`}
          checked={linked}
          disabled={props.disabled}
          onCheckedChange={(checked) =>
            props.onChange(checked ? '' : undefined)
          }
        />
        <FieldLabel htmlFor={`${id}-linked`}>
          {t('Search a knowledge base first')}
        </FieldLabel>
      </Field>
      {linked && <Field className='mt-3'>{options}</Field>}
    </>
  )
}
