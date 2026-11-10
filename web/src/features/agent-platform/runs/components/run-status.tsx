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

import { Badge } from '@/components/ui/badge'

import type { RunStatus } from '../schemas'

export function RunStatusBadge(props: { status: RunStatus }) {
  const { t } = useTranslation()
  const labels = {
    queued: t('Queued'),
    running: t('Running'),
    waiting_approval: t('Waiting for approval'),
    cancelling: t('Cancelling'),
    succeeded: t('Succeeded'),
    failed: t('Failed'),
    cancelled: t('Cancelled'),
    timed_out: t('Timed out'),
  }
  let variant: 'secondary' | 'destructive' | 'outline' | 'default' = 'secondary'
  if (props.status === 'succeeded') variant = 'default'
  if (props.status === 'failed' || props.status === 'timed_out') {
    variant = 'destructive'
  }
  if (props.status === 'cancelled') variant = 'outline'
  return <Badge variant={variant}>{labels[props.status]}</Badge>
}
