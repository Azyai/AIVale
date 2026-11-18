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

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

import type { BusinessTask } from '../schemas'
import { TaskStatusBadge } from './task-status'

export function RevisionReview(props: {
  task: BusinessTask
  revision: number
  conflict: boolean
  onRefresh?: () => void
  onAdopt: () => void
}) {
  const { t } = useTranslation()
  if (!props.conflict && props.task.revision === props.revision) return null
  return (
    <Alert>
      <AlertTitle>{t('Review the latest task version')}</AlertTitle>
      <AlertDescription>
        <p>
          {t(
            'Your edits are kept. Review the current task before applying them to its latest revision.'
          )}
        </p>
        {props.onRefresh && (
          <Button
            type='button'
            variant='outline'
            className='min-h-11 sm:min-h-0'
            onClick={props.onRefresh}
          >
            {t('Refresh task')}
          </Button>
        )}
        {props.task.revision !== props.revision && (
          <>
            <Accordion>
              <AccordionItem value='current'>
                <AccordionTrigger>{t('Latest saved task')}</AccordionTrigger>
                <AccordionContent>
                  <TaskStatusBadge status={props.task.status} />
                  <p className='mt-2 font-medium break-words'>
                    {props.task.title}
                  </p>
                  <h4 className='mt-3 font-medium'>{t('Task goal')}</h4>
                  <p className='break-words whitespace-pre-wrap'>
                    {props.task.description}
                  </p>
                  <h4 className='mt-3 font-medium'>
                    {t('Acceptance criteria')}
                  </h4>
                  <p className='break-words whitespace-pre-wrap'>
                    {props.task.acceptance_criteria}
                  </p>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
            <Button
              type='button'
              variant='outline'
              className='min-h-11 whitespace-normal sm:min-h-0'
              onClick={props.onAdopt}
            >
              {t('Use revision {{revision}} and keep my input', {
                revision: props.task.revision,
              })}
            </Button>
          </>
        )}
      </AlertDescription>
    </Alert>
  )
}
