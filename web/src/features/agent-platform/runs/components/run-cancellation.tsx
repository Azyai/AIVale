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
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CircleStop } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

import {
  isCurrentWorkspaceWriteSession,
  type WorkspaceWriteSession,
} from '../../lib/workspace-write-transport'
import { AgentRunApiError, cancelRun } from '../api'
import { isTerminalRun } from '../hooks/use-run-observation'
import {
  runCancelInputSchema,
  type RunCancelInput,
  type RunDetail,
} from '../schemas'

export function RunCancellation(props: {
  workspaceId: string
  runId: string
  session: WorkspaceWriteSession
  run?: RunDetail
  onRefresh: () => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [failure, setFailure] = useState<
    'denied' | 'unknown' | 'unavailable' | null
  >(null)
  const controller = useRef<AbortController | null>(null)
  const reasonId = useId()
  const client = useQueryClient()
  const form = useForm<RunCancelInput>({
    resolver: zodResolver(runCancelInputSchema),
    defaultValues: { reason: '' },
    mode: 'onChange',
  })
  const mutation = useMutation({
    retry: false,
    meta: { errorToast: false, errorRedirect: false },
    mutationFn: (input: RunCancelInput) => {
      controller.current?.abort()
      const attempt = new AbortController()
      controller.current = attempt
      return cancelRun(
        props.workspaceId,
        props.runId,
        input,
        props.session,
        attempt.signal
      )
    },
    onSuccess: () => {
      if (
        controller.current?.signal.aborted ||
        !isCurrentWorkspaceWriteSession(props.session)
      ) {
        return
      }
      setOpen(false)
      setFailure(null)
      form.reset()
      // A cancellation receipt is control intent, never a replacement for
      // the authorized run output or settlement response.
      void client.invalidateQueries({
        queryKey: [
          'agent-platform',
          'runs',
          props.session.userId,
          props.session.sessionId,
          props.workspaceId,
          'list',
        ],
      })
      props.onRefresh()
    },
    onError: (error) => {
      if (
        controller.current?.signal.aborted ||
        !isCurrentWorkspaceWriteSession(props.session)
      ) {
        return
      }
      if (error instanceof AgentRunApiError && error.status === 403) {
        setFailure('denied')
        return
      }
      if (
        error instanceof AgentRunApiError &&
        [401, 404].includes(error.status ?? 0)
      ) {
        setFailure('unavailable')
        props.onRefresh()
        return
      }
      setFailure('unknown')
    },
  })
  useEffect(
    () => () => {
      controller.current?.abort()
    },
    []
  )
  const currentSession = isCurrentWorkspaceWriteSession(props.session)
  const active = props.run !== undefined && !isTerminalRun(props.run.status)
  const cancelling = props.run?.status === 'cancelling'
  const messages = {
    denied: t('You do not have permission to cancel this run.'),
    unavailable: t('Run access is unavailable'),
    unknown: t(
      'The cancellation result could not be confirmed. Refresh the run to check its status before trying again.'
    ),
  }

  return (
    <>
      {active && (
        <div className='mb-3 flex justify-end'>
          <Button
            variant='outline'
            size='sm'
            disabled={cancelling || mutation.isPending || !currentSession}
            onClick={() => {
              setFailure(null)
              setOpen(true)
            }}
          >
            <CircleStop aria-hidden='true' />
            {cancelling ? t('Cancellation requested') : t('Cancel run')}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={open && currentSession}
        onOpenChange={(value) => {
          if (mutation.isPending) return
          setOpen(value)
          if (!value) {
            setFailure(null)
            form.reset()
          }
        }}
        title={t('Cancel this run?')}
        desc={t(
          'Cancellation stops new work and asks the current execution to stop. Confirmed charges remain, and an unknown model outcome may still require reconciliation.'
        )}
        confirmText={
          mutation.isPending
            ? t('Requesting cancellation...')
            : t('Confirm cancellation')
        }
        cancelBtnText={t('Keep running')}
        destructive
        isLoading={mutation.isPending}
        disabled={
          !form.formState.isValid || !currentSession || !active || cancelling
        }
        handleConfirm={() =>
          void form.handleSubmit((input) => mutation.mutate(input))()
        }
      >
        <div className='space-y-2'>
          <Label htmlFor={reasonId}>{t('Cancellation reason')}</Label>
          <Textarea
            id={reasonId}
            {...form.register('reason')}
            disabled={mutation.isPending}
            aria-invalid={Boolean(form.formState.errors.reason)}
            aria-describedby={`${reasonId}-help`}
            className='min-h-24'
          />
          <p id={`${reasonId}-help`} className='text-muted-foreground text-sm'>
            {t('Enter a reason using at most 1024 UTF-8 bytes.')}
          </p>
          {form.formState.errors.reason && (
            <p role='alert' className='text-destructive text-sm'>
              {t('Enter a nonempty reason using at most 1024 UTF-8 bytes.')}
            </p>
          )}
          {failure && (
            <p role='alert' className='text-destructive text-sm'>
              {messages[failure]}
            </p>
          )}
          {failure === 'unknown' && (
            <Button variant='outline' size='sm' onClick={props.onRefresh}>
              {t('Refresh')}
            </Button>
          )}
        </div>
      </ConfirmDialog>
    </>
  )
}
