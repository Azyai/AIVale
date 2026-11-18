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
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

import { BusinessTaskWriteError } from '../api'

export function WriteFeedback(props: {
  error: unknown
  unconfirmed: boolean
  pending: boolean
  onRetry: () => void
}) {
  const { t } = useTranslation()
  if (!props.error && !props.unconfirmed) return null
  let message = t('Unable to update this task. Your input has been kept.')
  if (
    props.error instanceof BusinessTaskWriteError &&
    props.error.code === 'AG_DRAFT_REVISION_CONFLICT'
  ) {
    message = t(
      'This task changed. Refresh the task to review the latest version before submitting again.'
    )
  }
  if (
    props.error instanceof BusinessTaskWriteError &&
    props.error.code === 'AG_INVALID_STATE'
  ) {
    message = t(
      'This action is no longer available. Refresh the task to review its current status.'
    )
  }
  if (props.unconfirmed) {
    message = t(
      'The result is unconfirmed. Retry the same request to check its receipt; your input is locked until it is confirmed.'
    )
  }
  return (
    <Alert variant='destructive' role='alert'>
      <AlertTitle>{t('Task update needs attention')}</AlertTitle>
      <AlertDescription>
        <p>{message}</p>
        {props.unconfirmed && (
          <Button
            className='min-h-11 sm:min-h-0'
            type='button'
            size='sm'
            variant='outline'
            disabled={props.pending}
            onClick={props.onRetry}
          >
            {t('Retry same request')}
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}
