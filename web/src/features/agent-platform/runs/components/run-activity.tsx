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

import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import { WorkspaceDate } from '../../components/workspace-display'
import { useWorkspaceDateFormat } from '../../hooks/use-workspace-date-format'
import type { RunEvent } from '../schemas'

export function RunActivity(props: {
  events: RunEvent[]
  trimmed: boolean
  cursorReset: boolean
  description?: boolean
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const date = useWorkspaceDateFormat()
  const eventLabels: Record<string, string> = {
    'run.queued': t('Run queued'),
    'run.started': t('Run started'),
    'run.succeeded': t('Run completed'),
    'run.failed': t('Run failed'),
    'run.cancelling': t('Cancellation requested'),
    'run.cancelled': t('Run cancelled'),
    'run.timed_out': t('Run timed out'),
    'step.started': t('Model step started'),
    'step.created': t('Model step prepared'),
    'step.succeeded': t('Model step completed'),
    'step.failed': t('Model step failed'),
    'step.cancelled': t('Model step cancelled'),
    'step.outcome_unknown': t('Model step needs reconciliation'),
    'model_call.prepared': t('Model call prepared'),
    'model_call.dispatched': t('Model call sent'),
    'model_call.responded': t('Model response received'),
    'model_call.settled': t('Model call settled'),
    'model_call.outcome_unknown': t('Model call needs reconciliation'),
    'model_call.reserved': t('Budget reserved'),
    'model_call.released': t('Budget released'),
    'model.call_unknown': t('Model call needs reconciliation'),
    'budget.reserved': t('Budget reserved'),
    'budget.settled': t('Budget settled'),
    'budget.released': t('Budget released'),
    'run.result_available': t('Run output available'),
  }
  return (
    <section className='min-w-0 border-t pt-6' aria-label={t('Run activity')}>
      <h3 className='font-semibold'>{t('Run activity')}</h3>
      {props.description !== false && (
        <p className='text-muted-foreground mt-1 text-sm'>
          {t(
            'Status events and model steps. Output appears above after completion.'
          )}
        </p>
      )}
      {(props.cursorReset || props.trimmed) && (
        <p role='status' className='text-muted-foreground mt-3 text-sm'>
          {props.cursorReset
            ? t(
                'Earlier events are no longer available. The current run details have been refreshed.'
              )
            : t('Showing the latest 200 events in this view.')}
        </p>
      )}
      {props.events.length === 0 ? (
        <p className='text-muted-foreground py-6 text-sm'>
          {t('No activity received yet.')}
        </p>
      ) : (
        <ol className='mt-4 max-h-96 divide-y overflow-auto overscroll-contain'>
          {props.events.map((event) => (
            <li
              key={event.seq}
              className='flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 text-sm'
            >
              <div className='min-w-0'>
                <span className='font-medium'>
                  {eventLabels[event.type] ?? t('Run status updated')}
                </span>
                {event.step_id && (
                  <span className='text-muted-foreground ml-2 [overflow-wrap:anywhere]'>
                    {t('Step {{id}}', { id: event.step_id })}
                  </span>
                )}
                {event.payload.error_code && (
                  <span className='text-destructive ml-2'>
                    {t('This operation did not complete normally.')}
                  </span>
                )}
              </div>
              <span className='text-muted-foreground shrink-0 text-xs tabular-nums'>
                {t('Event {{seq}}', { seq: formatNumber(event.seq, locale) })} ·{' '}
                <WorkspaceDate timestamp={event.created_at} format={date} />
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
