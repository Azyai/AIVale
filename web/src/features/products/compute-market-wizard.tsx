import { ArrowLeft, ArrowRight, Check } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { toIntlLocale } from '@/i18n/languages'
import { cn } from '@/lib/utils'

import {
  COMPUTE_PLATFORMS,
  COMPUTE_REGIONS,
  COMPUTE_STEPS,
  formatComputeCost,
  parseHourlyRateCents,
  type ComputeAccelerator,
} from './compute-market-data'
import { ComputeInstancePreview } from './compute-market-instance'
import {
  ComputeSettings,
  type ComputeConfiguration,
} from './compute-market-settings'
import { ComputeSpecification } from './compute-market-specification'

const panelKeys = [
  'Specification details',
  'Configure instance',
  'Review estimate',
  'Instance management',
] as const

export function ComputeMarketWizard(props: {
  accelerator: ComputeAccelerator
  onBack: () => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const item = props.accelerator
  const [step, setStep] = useState(0)
  const [configuration, setConfiguration] = useState<ComputeConfiguration>({
    cards: item.cardCounts[0],
    hours: 1,
    image: COMPUTE_PLATFORMS[item.platform].images[0],
    region: COMPUTE_REGIONS[0],
    hourlyRate: '',
  })
  const surface = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const rate = parseHourlyRateCents(configuration.hourlyRate)
  const total =
    rate === undefined
      ? undefined
      : configuration.cards * configuration.hours * rate
  const invalidRate =
    configuration.hourlyRate.trim() !== '' && rate === undefined
  const periodLabel =
    configuration.hours === 1
      ? t('1 hour')
      : t('{{count}} hours', { count: configuration.hours })
  const showEstimate = step === 1 || step === 2

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    surface.current?.scrollIntoView({ block: 'start' })
  }, [step])

  return (
    <section
      ref={surface}
      aria-labelledby='compute-configuration-heading'
      className='scroll-mt-[calc(var(--app-header-height)+1.25rem)]'
    >
      <Button
        type='button'
        variant='ghost'
        className='min-h-11 px-2.5'
        onClick={props.onBack}
      >
        <ArrowLeft aria-hidden='true' />
        {t('Back to the market')}
      </Button>
      <h1
        id='compute-configuration-heading'
        className='mt-4 text-3xl font-semibold tracking-tight sm:text-4xl'
      >
        {t('Compute configuration')}
      </h1>

      <ol
        className='bg-card border-border mt-6 grid grid-cols-2 gap-1 rounded-2xl border p-1.5 md:grid-cols-4'
        aria-label={t('Compute rental journey')}
      >
        {COMPUTE_STEPS.map((phase, index) => (
          <li
            key={phase.titleKey}
            aria-current={step === index ? 'step' : undefined}
            className={cn(
              'text-muted-foreground flex min-w-0 items-center gap-2 rounded-xl px-2.5 py-2.5 text-sm font-medium',
              step === index && 'bg-primary/10 text-primary'
            )}
          >
            <span
              aria-hidden='true'
              className={cn(
                'border-border flex size-6 shrink-0 items-center justify-center rounded-full border text-xs tabular-nums',
                step === index &&
                  'bg-primary text-primary-foreground border-transparent',
                step > index && 'bg-primary/10 text-primary border-transparent'
              )}
            >
              {step > index ? <Check className='size-3.5' /> : index + 1}
            </span>
            {t(phase.titleKey)}
          </li>
        ))}
      </ol>

      <div
        className={cn(
          'mt-5 grid min-w-0 gap-4',
          showEstimate &&
            'lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_23rem]'
        )}
      >
        <div
          className={cn(
            'min-w-0',
            step > 0 && 'bg-card border-border rounded-2xl border p-5 sm:p-7'
          )}
        >
          <h2
            ref={heading}
            tabIndex={-1}
            className='text-2xl font-semibold tracking-tight outline-none'
          >
            {t(panelKeys[step])}
          </h2>

          {step === 0 && (
            <div className='product-market-detail-enter'>
              <ComputeSpecification accelerator={item} />
            </div>
          )}
          {step === 1 && (
            <ComputeSettings
              accelerator={item}
              value={configuration}
              invalidRate={invalidRate}
              onChange={setConfiguration}
            />
          )}
          {step === 2 && (
            <div>
              <p className='text-muted-foreground mt-2 text-sm leading-6'>
                {t('Check your configuration and estimated compute costs.')}
              </p>
              <dl className='bg-muted/45 mt-5 grid gap-x-5 gap-y-4 rounded-xl p-4 text-sm sm:grid-cols-2 sm:p-5'>
                <SummaryItem
                  label={t('Accelerator')}
                  value={t('{{name}} × {{count}}', {
                    name: item.name,
                    count: configuration.cards,
                  })}
                />
                <SummaryItem
                  label={t('Runtime image')}
                  value={configuration.image}
                />
                <SummaryItem
                  label={t('Preferred region')}
                  value={t(configuration.region)}
                />
                <SummaryItem label={t('Rental period')} value={periodLabel} />
              </dl>
            </div>
          )}
          {step === 3 && (
            <ComputeInstancePreview
              accelerator={item}
              configuration={configuration}
              onBack={props.onBack}
            />
          )}

          {step < 3 && (
            <div className='border-border mt-6 flex flex-wrap justify-between gap-2 border-t pt-5'>
              <Button
                type='button'
                variant='outline'
                className='min-h-11 px-3.5'
                onClick={() =>
                  step === 0 ? props.onBack() : setStep(step - 1)
                }
              >
                <ArrowLeft aria-hidden='true' />
                {t('Back')}
              </Button>
              <Button
                type='button'
                className='min-h-11 px-3.5'
                disabled={step === 1 && invalidRate}
                onClick={() => setStep(step + 1)}
              >
                {t(
                  ['Configure instance', 'Review estimate', 'View delivery'][
                    step
                  ]
                )}
                <ArrowRight aria-hidden='true' />
              </Button>
            </div>
          )}
        </div>

        {showEstimate && (
          <aside
            aria-labelledby='compute-estimate-heading'
            className='bg-card border-border min-w-0 rounded-2xl border p-5 sm:p-6'
          >
            <h2 id='compute-estimate-heading' className='text-lg font-semibold'>
              {t('Cost estimate')}
            </h2>
            <p className='text-muted-foreground mt-1 text-sm'>{item.name}</p>
            <dl className='my-5 grid gap-3 text-sm'>
              <div className='flex flex-wrap justify-between gap-1.5'>
                <dt className='text-muted-foreground'>
                  {t('Rate per card-hour')}
                </dt>
                <dd className='font-medium tabular-nums'>
                  {rate === undefined ? '—' : formatComputeCost(rate, locale)}
                </dd>
              </div>
              <div className='flex flex-wrap justify-between gap-1.5'>
                <dt className='text-muted-foreground'>
                  {t('Accelerator count')}
                </dt>
                <dd className='font-medium tabular-nums'>
                  {configuration.cards === 1
                    ? t('1 card')
                    : t('{{count}} cards', { count: configuration.cards })}
                </dd>
              </div>
              <div className='flex flex-wrap justify-between gap-1.5'>
                <dt className='text-muted-foreground'>{t('Rental period')}</dt>
                <dd className='font-medium tabular-nums'>{periodLabel}</dd>
              </div>
            </dl>
            <div
              className='border-border flex flex-wrap items-baseline justify-between gap-2 border-t pt-4'
              role='status'
              aria-live='polite'
            >
              <span className='text-sm font-medium'>
                {t('Estimated total')}
              </span>
              <strong className='text-primary text-2xl font-semibold tracking-tight tabular-nums'>
                {total === undefined ? '—' : formatComputeCost(total, locale)}
              </strong>
            </div>
            <p className='text-muted-foreground mt-3 text-xs leading-5'>
              {t('Unit rate × cards × rental hours.')}{' '}
              {t('Final pricing and availability are confirmed offline.')}
            </p>
          </aside>
        )}
      </div>
    </section>
  )
}

function SummaryItem(props: { label: string; value: string }) {
  return (
    <div className='min-w-0'>
      <dt className='text-muted-foreground'>{props.label}</dt>
      <dd className='mt-1 font-medium wrap-break-word'>{props.value}</dd>
    </div>
  )
}
