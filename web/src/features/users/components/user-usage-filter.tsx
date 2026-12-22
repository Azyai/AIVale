import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { DatePicker } from '@/components/date-picker'
import { PillTabs } from '@/components/pill-tabs'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import dayjs from '@/lib/dayjs'

import type { ManagedUsage, UsagePeriod } from '../types'

type UserUsageFilterProps = {
  period?: UsagePeriod
  date?: string
  data?: ManagedUsage
  failed: boolean
  onRetry: () => void
  onChange: (period?: UsagePeriod, date?: string) => void
}

export function UserUsageFilter({
  period,
  date,
  data,
  failed,
  onRetry,
  onChange,
}: UserUsageFilterProps) {
  const { t } = useTranslation()
  return (
    <div className='flex min-w-0 flex-wrap items-center gap-2'>
      <PillTabs<UsagePeriod | 'all'>
        size='sm'
        className='max-w-full flex-wrap rounded-xl p-1 [&>button]:px-3'
        aria-label={t('Usage period')}
        value={period ?? 'all'}
        options={[
          { value: 'all', label: t('Total Used') },
          { value: 'week', label: t('By week') },
          { value: 'month', label: t('By month') },
          { value: 'quarter', label: t('By quarter') },
        ]}
        onChange={(next) =>
          next === 'all'
            ? onChange()
            : onChange(next, period ? date : undefined)
        }
      />
      {period && data && (
        <>
          <ButtonGroup aria-label={t('Usage period')}>
            <Button
              variant='outline'
              size='icon'
              aria-label={t('Previous period')}
              disabled={data.start_date <= '1970-01-01'}
              onClick={() =>
                onChange(
                  period,
                  dayjs(data.start_date).subtract(1, 'day').format('YYYY-MM-DD')
                )
              }
            >
              <ChevronLeft />
            </Button>
            <DatePicker
              className='w-auto px-2 text-xs tabular-nums sm:text-sm'
              triggerLabel={`${data.start_date} – ${data.end_date}`}
              selected={dayjs(date ?? data.as_of_date).toDate()}
              weekStartsOn={1}
              minDate={new Date(1970, 0, 1)}
              maxDate={dayjs(data.as_of_date).toDate()}
              onSelect={(day) => {
                if (day) onChange(period, dayjs(day).format('YYYY-MM-DD'))
              }}
            />
            <Button
              variant='outline'
              size='icon'
              aria-label={t('Next period')}
              disabled={data.current}
              onClick={() =>
                onChange(
                  period,
                  dayjs(data.end_date).add(1, 'day').format('YYYY-MM-DD')
                )
              }
            >
              <ChevronRight />
            </Button>
          </ButtonGroup>
          <span className='text-muted-foreground text-xs'>UTC+8</span>
          {!data.logging_enabled && (
            <span role='alert' className='text-destructive text-xs'>
              {t('Usage logging is disabled. Totals may be incomplete.')}
            </span>
          )}
        </>
      )}
      {period && date && (
        <Button size='sm' variant='ghost' onClick={() => onChange(period)}>
          {t('Current period')}
        </Button>
      )}
      {period && failed && (
        <div role='alert' className='flex items-center gap-2 text-sm'>
          {t('Unable to load usage')}
          <Button size='sm' variant='outline' onClick={onRetry}>
            {t('Retry')}
          </Button>
        </div>
      )}
    </div>
  )
}
