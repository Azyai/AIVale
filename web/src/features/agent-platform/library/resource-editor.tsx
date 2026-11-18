import { zodResolver } from '@hookform/resolvers/zod'
import { useId, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'

import type { WorkspaceWriteSession } from '../lib/workspace-write-transport'
import {
  resourceInputSchema,
  saveResource,
  type ResourceInput,
  type UserResource,
} from './api'
import { resources, resourceLabels, type ResourceKind } from './catalog'
import { useResourceAction } from './queries'

export function ResourceEditor(props: {
  kind: ResourceKind
  kindLocked?: boolean
  original?: UserResource
  session: WorkspaceWriteSession
  onSaved: (resource: UserResource) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const uploadGeneration = useRef(0)
  const [fileError, setFileError] = useState(false)
  const form = useForm<ResourceInput>({
    resolver: zodResolver(resourceInputSchema),
    defaultValues: {
      kind: props.kind,
      name: props.original?.name ?? '',
      description: props.original?.description ?? '',
      content: props.original?.content ?? '',
      visibility: props.original?.visibility ?? 'private',
    },
  })
  const kind = form.watch('kind')
  const visibility = form.watch('visibility')
  const mutation = useResourceAction(
    props.session,
    (values: ResourceInput, signal) =>
      saveResource(values, props.original, props.session, signal),
    (resource) => {
      toast.success(t('Resource saved'))
      props.onSaved(resource)
    }
  )
  const errors = form.formState.errors
  async function importFile(file: File | undefined) {
    const generation = ++uploadGeneration.current
    setFileError(false)
    if (!file) return
    try {
      if (file.size > 32768) throw new Error('File too large')
      const content = new TextDecoder('utf-8', { fatal: true }).decode(
        await file.arrayBuffer()
      )
      if (generation !== uploadGeneration.current) return
      form.setValue('content', content, {
        shouldDirty: true,
        shouldValidate: true,
      })
      if (!form.getValues('name')) {
        form.setValue('name', file.name.replace(/\.[^.]+$/, ''), {
          shouldDirty: true,
        })
      }
    } catch {
      if (generation === uploadGeneration.current) setFileError(true)
    }
  }
  return (
    <section className='resource-editor' aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>
        {t(props.original ? 'Edit resource' : 'Add resource')}
      </h3>
      <p className='text-muted-foreground mb-6 text-sm'>
        {t(
          'Save resources for yourself, or publish them for everyone to use in Agent Studio.'
        )}
      </p>
      <form
        className='grid gap-5'
        onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
      >
        <div className='grid gap-5 sm:grid-cols-2'>
          <Field>
            <FieldLabel htmlFor={`${id}-kind`}>{t('Resource type')}</FieldLabel>
            <NativeSelect
              id={`${id}-kind`}
              disabled={
                props.kindLocked ||
                Boolean(props.original) ||
                mutation.isPending
              }
              {...form.register('kind')}
            >
              {(['skill', 'tool', 'mcp'] as const).map((value) => (
                <NativeSelectOption key={value} value={value}>
                  {t(resourceLabels[value])}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-visibility`}>
              {t('Visibility')}
            </FieldLabel>
            <NativeSelect
              id={`${id}-visibility`}
              disabled={mutation.isPending}
              {...form.register('visibility')}
            >
              <NativeSelectOption value='private'>
                {t('Private — only me')}
              </NativeSelectOption>
              <NativeSelectOption value='public'>
                {t('Public — everyone')}
              </NativeSelectOption>
            </NativeSelect>
          </Field>
        </div>
        <p className='resource-visibility-note' role='status'>
          {t(
            visibility === 'public'
              ? 'This resource and its full content will appear in the public Resource Hall. Everyone can use it.'
              : 'Only you can see this resource and use it in your personal Agent workspace.'
          )}
        </p>
        <Field data-invalid={Boolean(errors.name)}>
          <FieldLabel htmlFor={`${id}-name`}>{t('Name')}</FieldLabel>
          <Input
            id={`${id}-name`}
            autoFocus
            maxLength={128}
            disabled={mutation.isPending}
            aria-invalid={Boolean(errors.name)}
            {...form.register('name')}
          />
          {errors.name && (
            <FieldError>
              {t('Enter a name up to 128 characters and 256 UTF-8 bytes.')}
            </FieldError>
          )}
        </Field>
        <Field data-invalid={Boolean(errors.description)}>
          <FieldLabel htmlFor={`${id}-description`}>
            {t('Description')}
          </FieldLabel>
          <Textarea
            id={`${id}-description`}
            rows={2}
            disabled={mutation.isPending}
            aria-invalid={Boolean(errors.description)}
            {...form.register('description')}
          />
          {errors.description && (
            <FieldError>
              {t('Keep the description within 2,000 UTF-8 bytes.')}
            </FieldError>
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-file`}>{t('Import a file')}</FieldLabel>
          <Input
            id={`${id}-file`}
            type='file'
            accept={
              kind === 'skill'
                ? '.md,.txt,text/markdown,text/plain'
                : '.json,application/json'
            }
            disabled={mutation.isPending}
            onChange={(event) => void importFile(event.target.files?.[0])}
          />
          <FieldDescription>
            {t(
              'UTF-8 text, up to 32 KiB. You can also paste or edit the content below.'
            )}
          </FieldDescription>
          {fileError && (
            <FieldError>
              {t('Unable to read this file. Choose UTF-8 text up to 32 KiB.')}
            </FieldError>
          )}
        </Field>
        <Field data-invalid={Boolean(errors.content)}>
          <FieldLabel htmlFor={`${id}-content`}>
            {t('Resource content')}
          </FieldLabel>
          <Textarea
            id={`${id}-content`}
            rows={10}
            className='font-mono text-sm'
            disabled={mutation.isPending}
            aria-invalid={Boolean(errors.content)}
            {...form.register('content')}
          />
          {kind === 'skill' && (
            <FieldDescription>
              {t(
                'Write reusable instructions in Markdown, or import a SKILL.md file.'
              )}
            </FieldDescription>
          )}
          {kind === 'tool' && (
            <>
              <FieldDescription>
                {t(
                  'Compose 1–8 built-in text operations in order. Example: {"steps":["trim","lowercase"]}.'
                )}
              </FieldDescription>
              <details>
                <summary className='cursor-pointer text-sm'>
                  {t('Available tool steps')}
                </summary>
                <p className='mt-2 text-sm break-words'>
                  {resources
                    .filter((item) => item.kind === 'tool')
                    .map((item) => item.id)
                    .join(', ')}
                </p>
              </details>
            </>
          )}
          {kind === 'mcp' && (
            <FieldDescription>
              {t(
                'Use a connection template: {"transport":"streamable_http","url":"https://example.com/mcp"}. Add credentials separately when connecting in your workspace.'
              )}
            </FieldDescription>
          )}
          {errors.content && (
            <FieldError>{t('Enter nonempty content up to 32 KiB.')}</FieldError>
          )}
        </Field>
        {mutation.isError && (
          <p role='alert' className='text-destructive text-sm'>
            {t(
              'Unable to save this resource. Check the content and refresh if it was changed elsewhere.'
            )}
          </p>
        )}
        <div className='flex flex-wrap gap-3'>
          <Button type='submit' disabled={mutation.isPending}>
            {t(mutation.isPending ? 'Saving...' : 'Save resource')}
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
