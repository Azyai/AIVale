/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { useWorkspaceWriteAttempt } from '@/features/agent-platform/hooks/use-workspace-write-attempt'
import { generateWorkspaceWriteKey } from '@/features/agent-platform/lib/workspace-write-fields'
import {
  assertWorkspaceWriteSession,
  type WorkspaceWriteSession,
} from '@/features/agent-platform/lib/workspace-write-transport'
import { handleServerError } from '@/lib/handle-server-error'

import { DatasetApiError, getDataset, saveDataset } from '../api'
import {
  datasetFormSchema,
  type Dataset,
  type DatasetFormValues,
} from '../schemas'

export function DatasetEditor(props: {
  workspaceId: string
  dataset?: Dataset
  session: WorkspaceWriteSession
  canWrite: boolean
  visible?: boolean
  onClose: () => void
  onSaved: (dataset: Dataset) => void
}) {
  const { t } = useTranslation()
  const formId = useId()
  const attempt = useWorkspaceWriteAttempt(props.session)
  const writeKey = useRef<{ fingerprint: string; key: string }>(null)
  const [revision, setRevision] = useState(props.dataset?.revision)
  const [conflict, setConflict] = useState(false)
  const [review, setReview] = useState<Dataset>()
  const form = useForm<DatasetFormValues>({
    resolver: zodResolver(datasetFormSchema),
    defaultValues: {
      name: props.dataset?.name ?? '',
      description: props.dataset?.description ?? '',
      purpose: props.dataset?.purpose ?? 'general',
    },
  })
  const mutation = useMutation({
    mutationFn: async (values: DatasetFormValues) => {
      if (!props.canWrite || conflict) return
      const controller = attempt.begin()
      if (!controller) return
      const fingerprint = JSON.stringify([values, revision])
      if (writeKey.current?.fingerprint !== fingerprint) {
        writeKey.current = {
          fingerprint,
          key: generateWorkspaceWriteKey('create'),
        }
      }
      try {
        const saved = await saveDataset({
          workspaceId: props.workspaceId,
          datasetId: props.dataset?.id,
          revision,
          values,
          key: writeKey.current.key,
          session: props.session,
          signal: controller.signal,
        })
        if (attempt.current(controller)) return saved
      } finally {
        attempt.finish(controller)
      }
    },
    onSuccess: (saved) => {
      if (!saved) return
      toast.success(t('Dataset saved'))
      props.onSaved(saved)
    },
    onError: (error) => {
      if (error instanceof DatasetApiError) {
        if (error.code === 'DS_REVISION_CONFLICT' && props.dataset) {
          setConflict(true)
          setReview(undefined)
        }
        for (const field of error.fields) {
          if (
            field === 'name' ||
            field === 'description' ||
            field === 'purpose'
          ) {
            form.setError(field, {
              message: t('Check this value and try again.'),
            })
          }
        }
      }
      handleServerError(error, t('Unable to save the dataset'))
    },
  })
  const reload = useMutation({
    mutationFn: async () => {
      if (!props.dataset || !props.canWrite || !conflict) return
      const controller = attempt.begin()
      if (!controller) return
      const makeError = (code: string, status?: number) =>
        new DatasetApiError(code, status)
      try {
        assertWorkspaceWriteSession(props.session, controller.signal, makeError)
        const latest = await getDataset(
          props.workspaceId,
          props.dataset.id,
          controller.signal
        )
        assertWorkspaceWriteSession(props.session, controller.signal, makeError)
        if (attempt.current(controller)) return latest
      } finally {
        attempt.finish(controller)
      }
    },
    onSuccess: (latest) => {
      if (!latest) return
      setRevision(latest.revision)
      setReview(latest)
      setConflict(false)
      writeKey.current = null
      mutation.reset()
    },
    onError: (error) =>
      handleServerError(
        error,
        t('Unable to reload the latest dataset revision')
      ),
  })
  const busy = mutation.isPending || reload.isPending
  const disabled = busy || !props.canWrite
  return (
    <Dialog
      open={props.visible ?? true}
      contentClassName='[--primary:var(--foreground)] [--primary-foreground:var(--background)]'
      onOpenChange={(open) => {
        if (!open && !busy) props.onClose()
      }}
      title={t(props.dataset ? 'Edit dataset' : 'Create dataset')}
      description={t(
        'Describe this data asset. Upload files as immutable versions after creating it.'
      )}
      footer={
        <>
          <Button variant='outline' disabled={busy} onClick={props.onClose}>
            {t('Cancel')}
          </Button>
          <Button type='submit' form={formId} disabled={disabled || conflict}>
            {t(mutation.isPending ? 'Saving...' : 'Save')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
      >
        <FieldGroup>
          <Field data-invalid={Boolean(form.formState.errors.name)}>
            <FieldLabel htmlFor={`${formId}-name`}>{t('Name')}</FieldLabel>
            <Input
              id={`${formId}-name`}
              {...form.register('name')}
              disabled={disabled}
              maxLength={128}
              aria-invalid={Boolean(form.formState.errors.name)}
            />
            <FieldError>
              {form.formState.errors.name &&
                t('Enter a name of 1 to 128 characters.')}
            </FieldError>
          </Field>
          <Field data-invalid={Boolean(form.formState.errors.description)}>
            <FieldLabel htmlFor={`${formId}-description`}>
              {t('Description')}
            </FieldLabel>
            <Textarea
              id={`${formId}-description`}
              {...form.register('description')}
              disabled={disabled}
              maxLength={4096}
              aria-invalid={Boolean(form.formState.errors.description)}
            />
            <FieldError>
              {form.formState.errors.description &&
                t('Keep the description within 4096 UTF-8 bytes.')}
            </FieldError>
          </Field>
          <Field>
            <FieldLabel htmlFor={`${formId}-purpose`}>
              {t('Purpose')}
            </FieldLabel>
            <NativeSelect
              id={`${formId}-purpose`}
              {...form.register('purpose')}
              disabled={disabled}
            >
              <NativeSelectOption value='general'>
                {t('General')}
              </NativeSelectOption>
              <NativeSelectOption value='evaluation'>
                {t('Evaluation')}
              </NativeSelectOption>
              <NativeSelectOption value='retrieval'>
                {t('Retrieval')}
              </NativeSelectOption>
            </NativeSelect>
          </Field>
          {conflict && (
            <div className='space-y-3 rounded-lg border p-3'>
              <p role='alert' className='text-sm'>
                {t(
                  'This dataset changed. Reload the latest revision before saving.'
                )}
              </p>
              <Button
                type='button'
                variant='outline'
                disabled={disabled}
                onClick={() => reload.mutate()}
              >
                {t(
                  reload.isPending
                    ? 'Reloading latest revision...'
                    : 'Reload latest revision and keep my edits'
                )}
              </Button>
              {reload.isError && (
                <p role='alert' className='text-destructive text-sm'>
                  {t('Unable to reload the dataset. Your edits are preserved.')}
                </p>
              )}
            </div>
          )}
          {review && (
            <section
              aria-label={t('Latest saved dataset')}
              className='space-y-3 rounded-lg border p-3 text-sm'
            >
              <h3 className='font-semibold'>{t('Latest saved dataset')}</h3>
              <p className='text-muted-foreground'>
                {t(
                  'Review the saved values below. Your edits are preserved; saving will apply them over this revision.'
                )}
              </p>
              <p className='font-medium'>
                {t('Saved revision: {{revision}}', {
                  revision: review.revision,
                })}
              </p>
              <dl className='space-y-2'>
                <div>
                  <dt className='text-muted-foreground'>{t('Name')}</dt>
                  <dd className='mt-1 [overflow-wrap:anywhere]'>
                    {review.name}
                  </dd>
                </div>
                <div>
                  <dt className='text-muted-foreground'>{t('Description')}</dt>
                  <dd className='mt-1 [overflow-wrap:anywhere] whitespace-pre-wrap'>
                    {review.description || t('No description')}
                  </dd>
                </div>
                <div>
                  <dt className='text-muted-foreground'>{t('Purpose')}</dt>
                  <dd className='mt-1'>
                    {t(
                      {
                        general: 'General',
                        evaluation: 'Evaluation',
                        retrieval: 'Retrieval',
                      }[review.purpose]
                    )}
                  </dd>
                </div>
              </dl>
            </section>
          )}
          {mutation.isError && !conflict && (
            <p role='alert' className='text-destructive text-sm'>
              {t(
                'The dataset was not saved. Your entries are kept so you can try again.'
              )}
            </p>
          )}
          {!props.canWrite && (
            <p role='status' className='text-muted-foreground text-sm'>
              {t('Editing requires write access to an active workspace.')}
            </p>
          )}
        </FieldGroup>
      </form>
    </Dialog>
  )
}
