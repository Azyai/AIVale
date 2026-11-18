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
import { ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Message, MessageContent } from '@/components/ai-elements/message'
import { CopyButton } from '@/components/copy-button'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { Markdown } from '@/components/ui/markdown'

import type { useRunObservation } from '../hooks/use-run-observation'
import type { RunDetail } from '../schemas'
import { RunActivity } from './run-activity'
import { RunStatusBadge } from './run-status'

export function AgentRunAnswer(props: {
  run: RunDetail
  observation: ReturnType<typeof useRunObservation>
  confirmedCost: string
  usageLabel: string
  noOutput: string
}) {
  const { t } = useTranslation()
  return (
    <section aria-label={t('Agent reply')} className='min-w-0 border-b pb-7'>
      <div className='mb-5 flex flex-wrap items-center justify-between gap-3'>
        <div className='flex flex-wrap items-center gap-3'>
          <h3 className='font-semibold'>{t('Agent reply')}</h3>
          <RunStatusBadge status={props.run.status} />
        </div>
        {props.run.content_allowed && props.run.result?.text && (
          <CopyButton
            value={props.run.result.text}
            variant='ghost'
            size='sm'
            aria-label={t('Copy run output')}
          >
            {t('Copy')}
          </CopyButton>
        )}
      </div>
      {props.run.error_code && (
        <Alert variant='destructive' className='mb-4'>
          <AlertTitle>{t('The run did not complete normally')}</AlertTitle>
          <AlertDescription>
            {t(
              'Review the activity and billing status before starting another run.'
            )}
          </AlertDescription>
        </Alert>
      )}
      <Message from='assistant' className='items-start'>
        <MessageContent
          variant='flat'
          className='w-full min-w-0 leading-7 [overflow-wrap:anywhere]'
        >
          {props.run.content_allowed && props.run.result?.text ? (
            <Markdown breaks>{props.run.result.text}</Markdown>
          ) : (
            <p className='text-muted-foreground py-5' role='status'>
              {props.noOutput}
            </p>
          )}
        </MessageContent>
      </Message>
      <Collapsible className='mt-5'>
        <CollapsibleTrigger
          render={<Button variant='ghost' size='sm' />}
          className='group text-muted-foreground'
        >
          {t('Task activity and usage')}
          <ChevronDown
            aria-hidden='true'
            className='size-4 transition-transform group-data-panel-open:rotate-180'
          />
        </CollapsibleTrigger>
        <CollapsibleContent className='mt-4 border-t pt-5'>
          <dl className='mb-6 flex flex-wrap gap-x-8 gap-y-3 text-sm'>
            <div>
              <dt className='text-muted-foreground'>{t('Billing status')}</dt>
              <dd className='mt-1'>{props.usageLabel}</dd>
            </div>
            {props.run.usage_allowed && (
              <div>
                <dt className='text-muted-foreground'>{t('Confirmed cost')}</dt>
                <dd className='mt-1 tabular-nums'>{props.confirmedCost}</dd>
              </div>
            )}
          </dl>
          <RunActivity
            events={props.observation.events}
            trimmed={props.observation.trimmed}
            cursorReset={props.observation.cursorReset}
          />
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}
