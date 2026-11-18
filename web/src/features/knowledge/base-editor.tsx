import { randomUUID } from '@/lib/random-id'
import { zodResolver } from '@hookform/resolvers/zod'
import { useId, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

import { saveKnowledgeBase } from './api'
import { useKnowledgeAction, type KnowledgeScope } from './queries'
import {
  knowledgeBaseInputSchema,
  type KnowledgeBase,
  type KnowledgeBaseInput,
} from './schemas'

export function BaseEditor(props: {
  scope: KnowledgeScope
  original?: KnowledgeBase
  onSaved: (base: KnowledgeBase) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [key] = useState(() => randomUUID())
  const form = useForm<KnowledgeBaseInput>({
    resolver: zodResolver(knowledgeBaseInputSchema),
    defaultValues: {
      name: props.original?.name ?? '',
      description: props.original?.description ?? '',
    },
  })
  const mutation = useKnowledgeAction(
    props.scope,
    (values: KnowledgeBaseInput, signal) =>
      saveKnowledgeBase(
        props.scope.workspaceId,
        values,
        props.original,
        key,
        props.scope.session,
        signal
      ),
    (base) => {
      toast.success(
        t(props.original ? 'Knowledge base updated' : 'Knowledge base created')
      )
      props.onSaved(base)
    }
  )
  const disabled =
    !props.scope.enabled || !props.scope.canWrite || mutation.isPending
  return (
    <section className='knowledge-editor' aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>
        {t(props.original ? 'Edit knowledge base' : 'Create knowledge base')}
      </h2>
      <p className='knowledge-description'>
        {t(
          'Keep related source documents together. Agents in this workspace can retrieve from this knowledge base.'
        )}
      </p>
      <form
        onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
        className='grid max-w-2xl gap-5'
      >
        <Field data-invalid={Boolean(form.formState.errors.name)}>
          <FieldLabel htmlFor={`${id}-name`}>{t('Name')}</FieldLabel>
          <Input
            id={`${id}-name`}
            autoFocus
            maxLength={256}
            disabled={disabled}
            aria-invalid={Boolean(form.formState.errors.name)}
            {...form.register('name')}
          />
          {form.formState.errors.name && (
            <FieldError>
              {t('Enter a nonblank name up to 256 UTF-8 bytes.')}
            </FieldError>
          )}
        </Field>
        <Field data-invalid={Boolean(form.formState.errors.description)}>
          <FieldLabel htmlFor={`${id}-description`}>
            {t('Description')}
          </FieldLabel>
          <Textarea
            id={`${id}-description`}
            maxLength={4000}
            rows={3}
            disabled={disabled}
            {...form.register('description')}
          />
          {form.formState.errors.description && (
            <FieldError>{t('Use no more than 4,000 UTF-8 bytes.')}</FieldError>
          )}
        </Field>
        <div className='flex gap-2'>
          <Button type='submit' disabled={disabled}>
            {t(mutation.isPending ? 'Saving...' : 'Save')}
          </Button>
          <Button
            type='button'
            variant='outline'
            disabled={mutation.isPending}
            onClick={props.onCancel}
          >
            {t('Cancel')}
          </Button>
        </div>
      </form>
    </section>
  )
}
