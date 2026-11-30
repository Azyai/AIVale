import { useTranslation } from 'react-i18next'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'

import {
  COMPUTE_HOURS,
  COMPUTE_PLATFORMS,
  COMPUTE_REGIONS,
  type ComputeAccelerator,
} from './compute-market-data'

export type ComputeConfiguration = {
  cards: number
  hours: number
  image: string
  region: (typeof COMPUTE_REGIONS)[number]
  hourlyRate: string
}

export function ComputeSettings(props: {
  accelerator: ComputeAccelerator
  value: ComputeConfiguration
  invalidRate: boolean
  onChange: (value: ComputeConfiguration) => void
}) {
  const { t } = useTranslation()
  const images = COMPUTE_PLATFORMS[props.accelerator.platform].images

  return (
    <div className='mt-2 space-y-5'>
      <p className='text-muted-foreground text-sm leading-6'>
        {t(
          'Choose an accelerator count, runtime image, and rental period. The cost estimate updates as you edit.'
        )}
      </p>
      <NumberChoice
        id='compute-card-count'
        label={t('Accelerator count')}
        options={props.accelerator.cardCounts}
        value={props.value.cards}
        optionLabel={(count) =>
          count === 1 ? t('1 card') : t('{{count}} cards', { count })
        }
        onChange={(cards) => props.onChange({ ...props.value, cards })}
      />
      <NumberChoice
        id='compute-rental-period'
        label={t('Rental period')}
        options={COMPUTE_HOURS}
        value={props.value.hours}
        optionLabel={(count) =>
          count === 1 ? t('1 hour') : t('{{count}} hours', { count })
        }
        onChange={(hours) => props.onChange({ ...props.value, hours })}
      />
      <div className='grid gap-5 sm:grid-cols-2'>
        <div className='min-w-0'>
          <Label htmlFor='compute-runtime-image' className='mb-2'>
            {t('Runtime image')}
          </Label>
          <Select
            value={props.value.image}
            items={images.map((value) => ({ label: value, value }))}
            onValueChange={(image) =>
              image && props.onChange({ ...props.value, image })
            }
          >
            <SelectTrigger
              id='compute-runtime-image'
              className='min-h-11 w-full'
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              {images.map((image) => (
                <SelectItem key={image} value={image}>
                  {image}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className='min-w-0'>
          <Label htmlFor='compute-region' className='mb-2'>
            {t('Preferred region')}
          </Label>
          <Select
            value={props.value.region}
            items={COMPUTE_REGIONS.map((value) => ({ label: t(value), value }))}
            onValueChange={(region) =>
              region && props.onChange({ ...props.value, region })
            }
          >
            <SelectTrigger id='compute-region' className='min-h-11 w-full'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              {COMPUTE_REGIONS.map((region) => (
                <SelectItem key={region} value={region}>
                  {t(region)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className='max-w-md min-w-0'>
        <Label htmlFor='compute-hourly-rate' className='mb-2'>
          {t('Rate per card-hour (CNY)')}
        </Label>
        <Input
          id='compute-hourly-rate'
          inputMode='decimal'
          className='min-h-11'
          value={props.value.hourlyRate}
          aria-invalid={props.invalidRate || undefined}
          aria-describedby='compute-hourly-rate-help'
          onChange={(event) =>
            props.onChange({
              ...props.value,
              hourlyRate: event.currentTarget.value,
            })
          }
        />
        <p
          id='compute-hourly-rate-help'
          className={cn(
            'mt-1.5 text-sm leading-5',
            props.invalidRate ? 'text-destructive' : 'text-muted-foreground'
          )}
        >
          {props.invalidRate
            ? t(
                'Enter a number from 0 to 99999.99 with at most two decimal places.'
              )
            : t(
                'Optional. Enter your quoted or budgeted rate to calculate an estimate.'
              )}
        </p>
      </div>
    </div>
  )
}

function NumberChoice(props: {
  id: string
  label: string
  options: readonly number[]
  value: number
  optionLabel: (value: number) => string
  onChange: (value: number) => void
}) {
  return (
    <div className='space-y-2'>
      <p id={props.id} className='text-sm font-medium'>
        {props.label}
      </p>
      <RadioGroup
        aria-labelledby={props.id}
        className='flex w-full flex-wrap gap-2'
        value={String(props.value)}
        onValueChange={(value) => props.onChange(Number(value))}
      >
        {props.options.map((value) => (
          <Label
            key={value}
            className={cn(
              'border-input bg-background hover:bg-muted/60 min-h-11 cursor-pointer rounded-lg border px-3 py-2.5',
              props.value === value &&
                'border-primary/45 bg-primary/8 text-primary'
            )}
          >
            <RadioGroupItem value={String(value)} className='after:inset-0' />
            <span className='tabular-nums'>{props.optionLabel(value)}</span>
          </Label>
        ))}
      </RadioGroup>
    </div>
  )
}
