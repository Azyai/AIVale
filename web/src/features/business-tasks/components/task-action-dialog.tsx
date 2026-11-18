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
import { useBusinessTaskWrite, useTaskActionLabels } from '../hooks'
import {
  actionFormSchema,
  isBusinessText,
  type BusinessTask,
  type TaskAction,
  type TaskReceipt,
} from '../schemas'
import { RevisionReview } from './revision-review'
import { WriteFeedback } from './write-feedback'

export function TaskActionDialog(props: {
  workspaceId: string
  session: WorkspaceWriteSession
  task: BusinessTask
  action: Exclude<TaskAction, 'edit'>
  applicationId?: string
  onClose: () => void
  onSaved: (receipt: TaskReceipt) => void
  onAccessLost: () => void
  suspended?: boolean
  onRefresh?: () => void
  actionAvailable?: boolean
}) {
  const { t } = useTranslation()
  const labels = useTaskActionLabels()
  const formId = useId()
  const [revision, setRevision] = useState(props.task.revision)
  const [discard, setDiscard] = useState(false)
  const form = useForm({
    resolver: zodResolver(actionFormSchema),
    defaultValues: { text: '', run_id: '' },
  })
  const write = useBusinessTaskWrite({
    workspaceId: props.workspaceId,
    session: props.session,
    onSuccess: props.onSaved,
    onAccessLost: props.onAccessLost,
  })
  const needsText = ['apply', 'deliver', 'reject', 'cancel'].includes(
    props.action
  )
  const dirty = form.formState.isDirty
  const conflict =
    write.error instanceof BusinessTaskWriteError &&
    write.error.code === 'AG_DRAFT_REVISION_CONFLICT'
  const close = () => {
    if (write.locked) return
    if (dirty) setDiscard(true)
    else props.onClose()
  }
  let textLabel = t('Application note (optional)')
  if (props.action === 'deliver') textLabel = t('Delivery content')
  if (props.action === 'reject' || props.action === 'cancel') {
    textLabel = t('Reason')
  }
  const descriptions = {
    publish: t(
      'Publishing makes this task visible to current workspace members.'
    ),
    apply: t('Introduce your approach. The task creator selects the assignee.'),
    withdraw: t(
      'Withdraw your active application. You can apply again before applications close.'
    ),
    assign: t(
      'Select this applicant as the only assignee. Other active applications will close.'
    ),
    start: t(
      'Move this task into progress. Starting work does not start an Agent run.'
    ),
    deliver: t(
      'Submit your work for review. A successful Run alone does not mean the task is accepted.'
    ),
    reject: t(
      'Explain what needs to change. The assignee can submit a new delivery version.'
    ),
    accept: t(
      'Confirm that the latest delivery meets the acceptance criteria.'
    ),
    cancel: t(
      'Cancel this business task. Linked runs and model charges are managed separately.'
    ),
  }
  return (
    <>
      <Dialog
        open={!props.suspended}
        onOpenChange={(open) => {
          if (!open && !props.suspended) close()
        }}
        title={labels[props.action]}
        description={descriptions[props.action]}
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
              variant={props.action === 'cancel' ? 'destructive' : 'default'}
              disabled={
                write.locked ||
                conflict ||
                revision !== props.task.revision ||
                props.actionAvailable === false
              }
            >
              {write.isPending ? t('Submitting...') : labels[props.action]}
            </Button>
          </>
        }
      >
        <Form {...form}>
          <form
            id={formId}
            onSubmit={form.handleSubmit((values) => {
              const content = values.text.trim()
              const limit = props.action === 'deliver' ? 32768 : 2048
              if (
                needsText &&
                (!isBusinessText(content, limit) ||
                  (props.action !== 'apply' && !content))
              ) {
                form.setError('text', {
                  message: t('Enter valid content within the allowed length.'),
                })
                return
              }
              if (
                props.action === 'publish' &&
                props.task.kind === 'bounty' &&
                !props.task.application_deadline_at
              ) {
                form.setError('root', {
                  message: t(
                    'Set an application deadline in the draft before publishing.'
                  ),
                })
                return
              }
              const body: Record<string, unknown> = {
                expected_revision: revision,
              }
              if (props.action === 'apply') body.note = content
              if (props.action === 'assign') {
                body.application_id = props.applicationId
              }
              if (props.action === 'deliver') {
                body.content = content
                if (values.run_id) body.run_id = values.run_id
              }
              if (props.action === 'reject' || props.action === 'cancel') {
                body.reason = content
              }
              write.submit({
                operation: props.action,
                taskId: props.task.id,
                body,
              })
            })}
          >
            <FieldGroup>
              <RevisionReview
                task={props.task}
                revision={revision}
                conflict={conflict}
                onRefresh={props.onRefresh}
                onAdopt={() => {
                  setRevision(props.task.revision)
                  write.reset()
                }}
              />
              {props.actionAvailable === false && (
                <p role='alert'>
                  {t(
                    'This action is no longer available. Refresh the task to review its current status.'
                  )}
                </p>
              )}
              <p className='font-medium break-words'>{props.task.title}</p>
              {needsText && (
                <FormField
                  control={form.control}
                  name='text'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{textLabel}</FormLabel>
                      <FormControl>
                        <Textarea
                          {...field}
                          rows={props.action === 'deliver' ? 7 : 4}
                          disabled={write.locked}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
              {props.action === 'deliver' && (
                <FormField
                  control={form.control}
                  name='run_id'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Related Run ID (optional)')}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          inputMode='numeric'
                          disabled={write.locked}
                        />
                      </FormControl>
                      <p className='text-muted-foreground text-sm'>
                        {t(
                          'Only your successful runs in this workspace can be linked.'
                        )}
                      </p>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
              {form.formState.errors.root && (
                <p role='alert' className='text-destructive text-sm'>
                  {form.formState.errors.root.message}
                </p>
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
