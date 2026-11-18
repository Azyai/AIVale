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
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import {
  useRunAdmission,
  type RunAdmissionOptions,
} from '../hooks/use-run-admission'
import { DebugRunFields } from './debug-fields'
import { RunInspector } from './run-inspector'

export function AgentDebugPanel(
  props: RunAdmissionOptions & { presentation?: 'app' }
) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const admission = useRunAdmission(props)
  const app = props.presentation === 'app'
  let sendLabel = app ? t('Send task') : t('Start run')
  if (admission.busy) sendLabel = t('Creating run...')
  const unavailableCopy = app
    ? t(
        'This Agent cannot run right now. Check execution availability or contact its administrator.'
      )
    : t(
        'You can edit, save and publish this Agent now. Running it requires the execution service and sufficient wallet balance.'
      )
  const result = admission.receipt && (
    <div className={app ? 'mb-7' : 'mt-8'}>
      <RunInspector
        workspaceId={props.workspaceId}
        runId={admission.receipt.id}
        session={props.session}
        compact
        presentation={props.presentation}
        onAccessLost={props.onAccessLost}
      />
      <div className='mt-3 flex justify-end'>
        <Link
          to='/agent-platform/w/$workspace_id/runs/$run_id'
          params={{
            workspace_id: props.workspaceId,
            run_id: admission.receipt.id,
          }}
          className={buttonVariants({ variant: 'ghost', size: 'sm' })}
        >
          {t('Open run details')}
        </Link>
      </div>
    </div>
  )
  return (
    <section
      className='min-w-0'
      aria-label={app ? t('Start a task') : undefined}
      aria-labelledby={app ? undefined : 'agent-debug-title'}
    >
      {!app && (
        <header className='mb-5 flex flex-wrap items-start justify-between gap-3'>
          <div>
            <h2 id='agent-debug-title' className='text-lg font-semibold'>
              {t('Online debugging')}
            </h2>
            <p className='text-muted-foreground mt-1 max-w-prose text-sm'>
              {t(
                'Run a saved configuration with your input and inspect its progress and result.'
              )}
            </p>
          </div>
          <Badge variant='secondary'>
            {t('Draft revision {{revision}}', {
              revision: formatNumber(props.draftRevision, locale),
            })}
          </Badge>
        </header>
      )}
      {props.hasUnsavedChanges && admission.runtimeAvailable && (
        <Alert className='mb-5'>
          <AlertTitle>{t('Save your changes before running')}</AlertTitle>
          <AlertDescription>
            {t(
              'Debugging uses the saved draft. Save or resolve your local changes before starting a run.'
            )}
          </AlertDescription>
        </Alert>
      )}
      {!admission.runtimeAvailable && (
        <Alert className='mb-5'>
          <AlertTitle>{t('Agent execution is unavailable')}</AlertTitle>
          <AlertDescription>
            {unavailableCopy}
            <div className='mt-3'>
              <Button
                type='button'
                size='sm'
                variant='outline'
                disabled={admission.capabilities.isFetching}
                onClick={() => void admission.capabilities.refetch()}
              >
                {t('Check execution availability')}
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}
      {admission.failure && (
        <Alert className='mb-5' variant='destructive'>
          <AlertTitle>
            {admission.unresolved
              ? t('Run creation result is unknown')
              : t('Unable to create this run')}
          </AlertTitle>
          <AlertDescription>
            {admission.failure === 'funding' && (
              <p>
                {t(
                  'Your wallet balance is insufficient. Top up your wallet and try again.'
                )}
              </p>
            )}
            {admission.unresolved
              ? t(
                  'Keep this page open. Recover the original request to check whether it was accepted without starting a second run.'
                )
              : t(
                  'Check the saved revision, wallet balance and current permissions before running again.'
                )}
            {admission.failure === 'expired' && (
              <p className='mt-2'>
                {t(
                  'The safe recovery window has ended. Check run history before creating another run; this page will not resend the request.'
                )}
              </p>
            )}
          </AlertDescription>
        </Alert>
      )}
      {app && result}
      <form
        hidden={!admission.runtimeAvailable && !admission.unresolved}
        noValidate
        onSubmit={(event) => void admission.submit(event)}
      >
        <DebugRunFields
          form={admission.form}
          disabled={
            admission.busy || admission.unresolved || !admission.allowed
          }
          currentVersionId={props.currentVersionId}
          publishedOnly={props.publishedOnly}
        />
        <div className='mt-5 flex flex-wrap items-center justify-between gap-3'>
          <p className='text-muted-foreground max-w-prose text-sm'>
            {t(
              'Model usage is charged to your wallet. Saved limits apply; displayed reservations are not final charges.'
            )}
          </p>
          {admission.unresolved ? (
            <Button
              type='button'
              disabled={
                admission.busy ||
                !admission.allowed ||
                admission.failure === 'expired'
              }
              onClick={admission.recover}
            >
              {admission.busy
                ? t('Recovering run...')
                : t('Recover original run')}
            </Button>
          ) : (
            <Button
              type='submit'
              disabled={
                admission.busy ||
                !admission.allowed ||
                (admission.form.watch('mode') === 'production' &&
                  !props.currentVersionId)
              }
            >
              {sendLabel}
            </Button>
          )}
        </div>
      </form>
      {!app && result}
    </section>
  )
}
