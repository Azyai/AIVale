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
import { useId, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { FieldGroup } from '@/components/ui/field'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { WorkspaceWriteSession } from '@/features/agent-platform/business-hall'

import { BusinessTaskWriteError } from '../api'
import { useBusinessTaskWrite } from '../hooks'
import {
  taskFormSchema,
  type BusinessTask,
  type TaskFormValues,
  type TaskKind,
  type TaskReceipt,
} from '../schemas'
import { RevisionReview } from './revision-review'
import { WriteFeedback } from './write-feedback'

function localDateInput(timestamp: number): string {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(timestamp - offset).toISOString().slice(0, 16)
}

export function TaskEditor(props: {
  workspaceId: string
  session: WorkspaceWriteSession
  kind: TaskKind
  task?: BusinessTask
  onClose: () => void
  onSaved: (receipt: TaskReceipt) => void
  onAccessLost: () => void
  suspended?: boolean
  onRefresh?: () => void
}) {
  const { t } = useTranslation()
  const formId = useId()
  const [discard, setDiscard] = useState(false)
  const [revision, setRevision] = useState(props.task?.revision)
  const form = useForm<TaskFormValues>({
    resolver: zodResolver(taskFormSchema),
    defaultValues: {
      title: props.task?.title ?? '',
      description: props.task?.description ?? '',
      acceptance_criteria: props.task?.acceptance_criteria ?? '',
      reward_note: props.task?.reward_note ?? '',
      deadline: localDateInput(props.task?.deadline_at ?? 0),
      application_deadline: localDateInput(
        props.task?.application_deadline_at ?? 0
      ),
    },
  })
  const write = useBusinessTaskWrite({
    workspaceId: props.workspaceId,
    session: props.session,
    onSuccess: props.onSaved,
    onAccessLost: props.onAccessLost,
  })
  const dirty = form.formState.isDirty
  const conflict =
    write.error instanceof BusinessTaskWriteError &&
    write.error.code === 'AG_DRAFT_REVISION_CONFLICT'
  const stale = Boolean(props.task && props.task.revision !== revision)
  const close = () => {
    if (write.locked) return
    if (dirty) setDiscard(true)
    else props.onClose()
  }
  const submit = (values: TaskFormValues) => {
    const body: Record<string, unknown> = {
      title: values.title,
      description: values.description,
      acceptance_criteria: values.acceptance_criteria,
      reward_note: values.reward_note,
      deadline_at: values.deadline ? Date.parse(values.deadline) : 0,
      application_deadline_at: values.application_deadline
        ? Date.parse(values.application_deadline)
        : 0,
    }
    if (props.task) body.expected_revision = revision
    else body.kind = props.kind
    write.submit({
      operation: props.task ? 'edit' : 'create',
      taskId: props.task?.id,
      body,
    })
  }
  return (
    <>
      <Dialog
        open={!props.suspended}
        onOpenChange={(open) => {
          if (!open && !props.suspended) close()
        }}
        title={props.task ? t('Edit draft') : t('Create task draft')}
        description={t(
          'Describe the goal and acceptance criteria. Publish the saved draft when it is ready.'
        )}
        showCloseButton={!write.locked}
        footer={
          <>
            <Button
              className='min-h-11 sm:min-h-0'
              type='button'
              variant='outline'
              disabled={write.locked}
              onClick={close}
            >
              {t('Cancel')}
            </Button>
            <Button
              className='min-h-11 sm:min-h-0'
              type='submit'
              form={formId}
              disabled={write.locked || stale || conflict}
            >
              {write.isPending ? t('Saving...') : t('Save draft')}
            </Button>
          </>
        }
      >
        <Form {...form}>
          <form id={formId} onSubmit={form.handleSubmit(submit)}>
            <FieldGroup>
              {props.task && revision && (
                <RevisionReview
                  task={props.task}
                  revision={revision}
                  conflict={conflict}
                  onRefresh={props.onRefresh}
                  onAdopt={() => {
                    setRevision(props.task?.revision)
                    write.reset()
                  }}
                />
              )}
              <FormField
                control={form.control}
                name='title'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Task title')}</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        maxLength={320}
                        disabled={write.locked}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='description'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Task goal')}</FormLabel>
                    <FormControl>
                      <Textarea {...field} rows={4} disabled={write.locked} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='acceptance_criteria'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Acceptance criteria')}</FormLabel>
                    <FormControl>
                      <Textarea {...field} rows={4} disabled={write.locked} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='deadline'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Task deadline (optional)')}</FormLabel>
                    <FormControl>
                      <Input
                        type='datetime-local'
                        {...field}
                        disabled={write.locked}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {props.kind === 'bounty' && (
                <>
                  <FormField
                    control={form.control}
                    name='application_deadline'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Application deadline')}</FormLabel>
                        <FormControl>
                          <Input
                            type='datetime-local'
                            {...field}
                            disabled={write.locked}
                          />
                        </FormControl>
                        <p className='text-muted-foreground text-sm'>
                          {t('Required before publishing an internal bounty.')}
                        </p>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name='reward_note'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {t('Contribution note (optional)')}
                        </FormLabel>
                        <FormControl>
                          <Textarea
                            {...field}
                            rows={2}
                            disabled={write.locked}
                          />
                        </FormControl>
                        <p className='text-muted-foreground text-sm'>
                          {t(
                            'Describe team recognition or contribution expectations. Internal bounties do not transfer money.'
                          )}
                        </p>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </>
              )}
              <WriteFeedback
                error={write.error}
                unconfirmed={Boolean(write.unconfirmed)}
                pending={write.isPending}
                onRetry={write.retry}
              />
            </FieldGroup>
          </form>
        </Form>
      </Dialog>
      <ConfirmDialog
        className='[&_button]:min-h-11 sm:[&_button]:min-h-0'
        open={discard && !props.suspended}
        onOpenChange={setDiscard}
        title={t('Discard unsaved task changes?')}
        desc={t('Your unsaved input will be removed.')}
        destructive
        confirmText={t('Discard changes')}
        handleConfirm={props.onClose}
      />
    </>
  )
}
