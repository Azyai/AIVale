import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  CircuitBoard,
  Cpu,
  Search,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { toIntlLocale } from '@/i18n/languages'
import { cn } from '@/lib/utils'

import {
  COMPUTE_ACCELERATORS,
  COMPUTE_PLATFORMS,
  COMPUTE_WORKLOADS,
  type ComputeAccelerator,
  type ComputePlatform,
  type ComputeWorkload,
} from './compute-market-data'
import {
  COMPUTE_CATEGORY_KEYS,
  COMPUTE_METRIC_KEYS,
  COMPUTE_PROFILES,
  formatComputeMetric,
} from './compute-market-performance'

import './compute-market-catalog.css'

const platforms = ['all', 'nvidia', 'ascend', 'cambricon'] as const
const workloads = Object.keys(COMPUTE_WORKLOADS) as ComputeWorkload[]
const INITIAL_VISIBLE_CONFIGURATIONS = 12

export function ComputeMarketCatalog(props: {
  onSelect: (accelerator: ComputeAccelerator) => void
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [platform, setPlatform] = useState<ComputePlatform | 'all'>('all')
  const [workload, setWorkload] = useState<ComputeWorkload | 'all'>('all')
  const [showAll, setShowAll] = useState(false)
  const normalizedQuery = query.trim().toLowerCase()
  const accelerators = COMPUTE_ACCELERATORS.filter((item) => {
    const vendor = COMPUTE_PLATFORMS[item.platform]
    const profile = COMPUTE_PROFILES[item.id]
    const searchable = [
      item.name,
      vendor.labelKey,
      t(vendor.labelKey),
      vendor.accelerator,
      profile.architecture,
    ]
    return (
      (platform === 'all' || platform === item.platform) &&
      (workload === 'all' || item.workloads.includes(workload)) &&
      searchable.some((value) => value.toLowerCase().includes(normalizedQuery))
    )
  })
  const visibleAccelerators = showAll
    ? accelerators
    : accelerators.slice(0, INITIAL_VISIBLE_CONFIGURATIONS)

  function resetFilters() {
    setQuery('')
    setPlatform('all')
    setWorkload('all')
    setShowAll(false)
  }

  return (
    <section
      className='mt-10 sm:mt-12'
      id='compute-resources'
      aria-labelledby='compute-resources-heading'
    >
      <div className='flex flex-wrap items-end justify-between gap-x-8 gap-y-3'>
        <div>
          <h2
            id='compute-resources-heading'
            className='text-2xl font-semibold tracking-tight sm:text-3xl'
          >
            {t('Browse resources')}
          </h2>
          <p className='text-muted-foreground mt-2 text-sm leading-6'>
            {t(
              'Compare memory, published performance, and workloads before choosing a configuration.'
            )}
          </p>
        </div>
        <p
          className='text-muted-foreground text-sm'
          role='status'
          aria-live='polite'
        >
          {t('Matching configurations ({{count}})', {
            count: accelerators.length,
          })}
        </p>
      </div>

      <div className='border-border/80 mt-5 flex flex-wrap items-center justify-between gap-3 border-y py-3'>
        <div
          className='flex flex-wrap items-center gap-1'
          role='group'
          aria-label={t('Filter by accelerator')}
        >
          {platforms.map((value) => (
            <Button
              key={value}
              type='button'
              variant='ghost'
              className='text-muted-foreground aria-pressed:bg-primary/10 aria-pressed:text-primary min-h-11 px-3 aria-pressed:font-semibold'
              aria-pressed={platform === value}
              onClick={() => setPlatform(value)}
            >
              {value === 'all'
                ? t('All resources')
                : t(COMPUTE_PLATFORMS[value].labelKey)}
            </Button>
          ))}
        </div>
        <div className='flex w-full flex-col gap-2 sm:w-auto sm:flex-row'>
          <div className='relative sm:w-48 lg:w-60'>
            <Search
              aria-hidden='true'
              className='text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2'
            />
            <Input
              type='search'
              value={query}
              className='bg-card min-h-11 pl-9'
              placeholder={t('Search accelerators')}
              aria-label={t('Search accelerators')}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </div>
          <Select
            value={workload}
            onValueChange={(value) => value && setWorkload(value)}
            items={[
              { value: 'all', label: t('All workloads') },
              ...workloads.map((value) => ({
                value,
                label: t(COMPUTE_WORKLOADS[value]),
              })),
            ]}
          >
            <SelectTrigger
              aria-label={t('Filter by workload')}
              className='bg-card min-h-11 w-full sm:w-44'
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectItem value='all'>{t('All workloads')}</SelectItem>
              {workloads.map((value) => (
                <SelectItem key={value} value={value}>
                  {t(COMPUTE_WORKLOADS[value])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {accelerators.length > 0 ? (
        <>
          <div
            id='compute-configuration-list'
            className='product-market-grid compute-market-grid mt-5'
          >
            {visibleAccelerators.map((item) => (
              <AcceleratorCard
                key={item.id}
                accelerator={item}
                onSelect={() => props.onSelect(item)}
              />
            ))}
          </div>
          {accelerators.length > INITIAL_VISIBLE_CONFIGURATIONS && (
            <div className='mt-5 flex justify-center'>
              <Button
                type='button'
                variant='outline'
                className='min-h-11 px-4'
                aria-expanded={showAll}
                aria-controls='compute-configuration-list'
                onClick={() => setShowAll(!showAll)}
              >
                {showAll
                  ? t('Show fewer configurations')
                  : t('Show all configurations')}
                {showAll ? (
                  <ChevronUp aria-hidden='true' />
                ) : (
                  <ChevronDown aria-hidden='true' />
                )}
              </Button>
            </div>
          )}
        </>
      ) : (
        <EmptyState
          icon={Search}
          className='bg-card mt-5 min-h-64 rounded-2xl'
          bordered
          title={t('No matching configurations')}
          description={t('Try another accelerator name or clear the filters.')}
          action={
            <Button
              type='button'
              variant='outline'
              className='min-h-11'
              onClick={resetFilters}
            >
              {t('Clear filters')}
            </Button>
          }
        />
      )}
    </section>
  )
}

function AcceleratorCard(props: {
  accelerator: ComputeAccelerator
  onSelect: () => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const item = props.accelerator
  const vendor = COMPUTE_PLATFORMS[item.platform]
  const profile = COMPUTE_PROFILES[item.id]
  const bandwidth = profile.metrics.find(
    ({ kind }) => kind === 'bandwidth' || kind === 'maximumBandwidth'
  )
  const peak = profile.metrics.find(
    ({ unit }) => unit === 'TFLOPS' || unit === 'PFLOPS' || unit === 'TOPS'
  )
  const cardMetrics = [bandwidth, peak].filter((metric) => metric !== undefined)
  if (!cardMetrics.length && profile.metrics[0]) {
    cardMetrics.push(profile.metrics[0])
  }
  const Icon = item.platform === 'nvidia' ? Cpu : CircuitBoard
  const headingId = `compute-catalog-${item.id}`

  return (
    <article
      aria-labelledby={headingId}
      className='compute-market-card flex min-w-0 flex-col p-5'
      data-platform={item.platform}
    >
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <span className='compute-market-card-icon flex size-12 shrink-0 items-center justify-center rounded-2xl'>
          <Icon aria-hidden='true' className='size-6' />
        </span>
        <span className='compute-market-card-category rounded-full px-2.5 py-1 text-xs font-semibold'>
          {t(COMPUTE_CATEGORY_KEYS[profile.category])}
        </span>
      </div>
      <p className='text-muted-foreground mt-3 text-xs font-medium'>
        {t(vendor.labelKey)}
      </p>
      <h3
        id={headingId}
        className='mt-1 text-xl leading-tight font-semibold tracking-tight break-words'
      >
        {item.name}
      </h3>
      <p className='text-muted-foreground mt-2 flex-1 text-sm leading-relaxed break-words'>
        {t(profile.summaryKey)}
      </p>
      <ul className='mt-3 flex min-h-5 flex-wrap gap-1.5'>
        {item.workloads.map((workload) => (
          <li key={workload}>
            <Badge
              variant='secondary'
              className='compute-market-card-workload h-auto min-h-5 border-0 px-2 whitespace-normal'
            >
              {t(COMPUTE_WORKLOADS[workload])}
            </Badge>
          </li>
        ))}
      </ul>
      <dl
        className={cn(
          'compute-market-card-metrics my-4 grid gap-x-2 gap-y-3 rounded-[0.85rem] p-3 text-sm',
          cardMetrics.length === 2 ? 'grid-cols-3' : 'grid-cols-2'
        )}
      >
        <div className='min-w-0'>
          <dt className='text-muted-foreground text-xs leading-4'>
            {t('Memory per card')}
          </dt>
          <dd className='mt-1 font-semibold break-words tabular-nums'>
            {item.memory ? `${item.memory} GB` : t('Depends on configuration')}
          </dd>
        </div>
        {cardMetrics.map((metric) => (
          <div key={metric.kind} className='min-w-0'>
            <dt className='text-muted-foreground text-xs leading-4'>
              {t(COMPUTE_METRIC_KEYS[metric.kind])}
            </dt>
            <dd className='mt-1 font-semibold break-words tabular-nums'>
              {formatComputeMetric(metric, locale)}
            </dd>
          </div>
        ))}
        {cardMetrics.length === 0 && (
          <div className='min-w-0'>
            <dt className='text-muted-foreground text-xs leading-4'>
              {t('Peak performance')}
            </dt>
            <dd className='mt-1 font-semibold break-words'>
              {t('Verify the exact board')}
            </dd>
          </div>
        )}
      </dl>
      <div className='mt-auto flex flex-wrap items-center justify-between gap-x-2 gap-y-1'>
        <span className='text-muted-foreground text-xs'>
          {profile.architecture}
        </span>
        <Button
          type='button'
          variant='ghost'
          className='compute-market-card-action min-h-11 rounded-xl px-3 font-semibold'
          aria-label={t('View specs for {{name}}', { name: item.name })}
          onClick={props.onSelect}
        >
          {t('View specifications')}
          <ArrowRight aria-hidden='true' />
        </Button>
      </div>
    </article>
  )
}
