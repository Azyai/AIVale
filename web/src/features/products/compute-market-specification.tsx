import { CircuitBoard, Cpu, Layers3, Workflow } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import {
  COMPUTE_PLATFORMS,
  COMPUTE_WORKLOADS,
  type ComputeAccelerator,
} from './compute-market-data'
import {
  ComputeAscendDeployment,
  ComputeStrataDeployment,
} from './compute-market-deployment'
import {
  ComputeDetailLink,
  ComputeTaskEfficiency,
} from './compute-market-efficiency'
import {
  ASCEND_SERVER_REFERENCES,
  COMPUTE_HARDWARE,
  COMPUTE_POWER_KEYS,
} from './compute-market-efficiency-data'
import {
  COMPUTE_CATEGORY_KEYS,
  COMPUTE_METRIC_KEYS,
  COMPUTE_PROFILES,
  formatComputeMetric,
} from './compute-market-performance'

export function ComputeSpecification(props: {
  accelerator: ComputeAccelerator
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const item = props.accelerator
  const vendor = COMPUTE_PLATFORMS[item.platform]
  const profile = COMPUTE_PROFILES[item.id]
  const hardware = COMPUTE_HARDWARE[item.id]
  const server = ASCEND_SERVER_REFERENCES[item.id]
  const Icon = item.platform === 'nvidia' ? Cpu : CircuitBoard
  const runtimeStack =
    item.platform === 'nvidia' && !item.workloads.includes('creative')
      ? ['PyTorch + CUDA', 'TensorRT']
      : vendor.images

  return (
    <div className='mt-4 space-y-6'>
      <header className='relative isolate flex min-w-0 gap-4 overflow-hidden rounded-xl bg-[#12203d] p-5 text-white sm:p-6'>
        <div
          aria-hidden='true'
          className='pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_100%_0%,#2d4b83_0%,transparent_66%)]'
        />
        <div className='flex size-11 shrink-0 items-center justify-center rounded-xl border border-blue-200/30 bg-blue-200/10 text-blue-100 sm:size-13'>
          <Icon className='size-6' aria-hidden='true' />
        </div>
        <div className='min-w-0'>
          <h3 className='text-2xl leading-tight font-semibold tracking-tight break-words sm:text-3xl'>
            {item.name}
          </h3>
          <p className='mt-1.5 max-w-3xl text-sm leading-6 text-slate-200'>
            {t(profile.summaryKey)}
          </p>
          <ul className='mt-4 flex flex-wrap gap-2'>
            <li>
              <Badge
                variant='outline'
                className='h-auto min-h-6 border-blue-100/35 px-2.5 whitespace-normal text-blue-50'
              >
                {t(COMPUTE_CATEGORY_KEYS[profile.category])}
              </Badge>
            </li>
            <li>
              <Badge
                variant='outline'
                className='min-h-6 border-blue-100/35 px-2.5 text-blue-50'
              >
                {profile.architecture}
              </Badge>
            </li>
          </ul>
        </div>
      </header>

      <div className='grid min-w-0 gap-6 2xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] 2xl:gap-8'>
        <section aria-labelledby='compute-hardware-metrics'>
          <h3
            id='compute-hardware-metrics'
            className='text-lg font-semibold tracking-tight'
          >
            {t('Performance specifications')}
          </h3>
          <dl className='border-border bg-muted/35 mt-3 grid grid-cols-2 gap-x-1 rounded-xl border px-1 text-sm md:grid-cols-[repeat(auto-fit,minmax(145px,1fr))] md:gap-x-2'>
            <div className='min-w-0 px-3 py-4 sm:px-4'>
              <dt className='text-muted-foreground text-xs'>
                {t('Memory per card')}
              </dt>
              <dd className='mt-1.5 text-base font-semibold break-words tabular-nums sm:text-lg'>
                {item.memory
                  ? `${item.memory} GB`
                  : t('Depends on configuration')}
              </dd>
              {profile.memoryType && (
                <dd className='text-muted-foreground mt-1 text-xs'>
                  {profile.memoryType}
                </dd>
              )}
            </div>
            {profile.metrics.map((metric) => (
              <div key={metric.kind} className='min-w-0 px-3 py-4 sm:px-4'>
                <dt className='text-muted-foreground text-xs leading-5'>
                  {t(COMPUTE_METRIC_KEYS[metric.kind])}
                </dt>
                <dd className='mt-1.5 text-base font-semibold break-words tabular-nums sm:text-lg'>
                  {formatComputeMetric(metric, locale)}
                </dd>
              </div>
            ))}
            {profile.metrics.length === 0 && (
              <div className='min-w-0 px-3 py-4 sm:px-4'>
                <dt className='text-muted-foreground text-xs'>
                  {t('Peak performance')}
                </dt>
                <dd className='mt-1.5 text-base font-semibold break-words sm:text-lg'>
                  {t('Verify the exact board')}
                </dd>
              </div>
            )}
          </dl>
          {profile.metrics.length > 0 && (
            <p className='text-muted-foreground mt-2.5 max-w-prose text-xs leading-5'>
              {t(
                'Published values are hardware specifications. Compare compute figures at the same precision and sparsity. Workload throughput depends on the model, runtime, and configuration.'
              )}
            </p>
          )}
          {hardware && (
            <div className='border-border bg-card mt-4 rounded-xl border p-4'>
              <h4 className='text-sm font-semibold'>
                {t('Board specifications')}
              </h4>
              <dl className='mt-3 grid grid-cols-2 gap-3 text-sm'>
                <div className='min-w-0'>
                  <dt className='text-muted-foreground text-xs'>
                    {t(COMPUTE_POWER_KEYS[hardware.power[1]])}
                  </dt>
                  <dd className='mt-1 font-semibold tabular-nums'>
                    {formatNumber(hardware.power[0], locale)} W
                  </dd>
                </div>
                <div className='min-w-0'>
                  <dt className='text-muted-foreground text-xs'>
                    {t('Hardware interface')}
                  </dt>
                  <dd className='mt-1 font-semibold break-words tabular-nums'>
                    {hardware.connection}
                  </dd>
                </div>
              </dl>
              <p className='text-muted-foreground mt-2.5 max-w-3xl text-xs leading-5'>
                {t(
                  'Board power and link ratings are manufacturer design specifications. Measure wall power and transfer time under your own workload.'
                )}
              </p>
              {hardware.source && (
                <ComputeDetailLink
                  href={hardware.source}
                  label={t('Board specifications')}
                />
              )}
            </div>
          )}
          {server && (
            <div className='border-border bg-card mt-4 rounded-xl border p-4'>
              <h4 className='text-sm font-semibold'>
                {t('Manufacturer server reference')}
              </h4>
              <p className='text-muted-foreground mt-2 max-w-3xl text-sm leading-6'>
                {t(server.descriptionKey)}
              </p>
              <ComputeDetailLink
                href={server.url}
                label={t('Huawei server specifications')}
              />
            </div>
          )}
        </section>

        <div className='min-w-0 space-y-6'>
          <section
            aria-labelledby='compute-practical-workloads'
            className='border-primary/15 bg-primary/5 rounded-xl border px-4 py-4 sm:px-5'
          >
            <div className='flex items-center gap-2.5'>
              <Workflow
                className='text-primary size-5 shrink-0'
                aria-hidden='true'
              />
              <h3
                id='compute-practical-workloads'
                className='text-lg font-semibold tracking-tight'
              >
                {t('What it can run')}
              </h3>
            </div>
            <p className='mt-2 max-w-prose text-sm leading-6'>
              {t(profile.workloadKey)}
            </p>
            <ul className='mt-3 flex flex-wrap gap-1.5'>
              {item.workloads.map((workload) => (
                <li key={workload}>
                  <Badge
                    variant='outline'
                    className='bg-card h-auto min-h-6 whitespace-normal'
                  >
                    {t(COMPUTE_WORKLOADS[workload])}
                  </Badge>
                </li>
              ))}
            </ul>
          </section>

          <ComputeTaskEfficiency id={item.id} />
        </div>
      </div>

      <ComputeAscendDeployment id={item.id} />
      {item.id === 'rtx-3090' && <ComputeStrataDeployment />}

      <section aria-labelledby='compute-sizing-notes'>
        <div className='flex items-center gap-2.5'>
          <Layers3
            className='text-primary size-5 shrink-0'
            aria-hidden='true'
          />
          <h3
            id='compute-sizing-notes'
            className='text-lg font-semibold tracking-tight'
          >
            {t('Configuration and trade-offs')}
          </h3>
        </div>
        <div className='divide-border/85 mt-3 divide-y border-y'>
          <dl className='grid gap-4 py-4 text-sm sm:grid-cols-2'>
            <div>
              <dt className='text-muted-foreground text-xs'>
                {t('Card counts for planning')}
              </dt>
              <dd className='mt-1.5 font-semibold tabular-nums'>
                {item.cardCounts.join(' / ')}
              </dd>
            </div>
            <div>
              <dt className='text-muted-foreground text-xs'>
                {t('Runtime stack')}
              </dt>
              <dd className='mt-1.5 font-semibold break-words'>
                {runtimeStack.join(' / ')}
              </dd>
            </div>
          </dl>
          <div className='grid gap-4 py-4 sm:grid-cols-2 sm:gap-6'>
            <div>
              <h4 className='text-sm font-semibold'>{t('How to size it')}</h4>
              <p className='text-muted-foreground mt-1.5 max-w-3xl text-sm leading-6'>
                {t(profile.sizingKey)}
              </p>
            </div>
            <div>
              <h4 className='text-sm font-semibold'>{t('What to verify')}</h4>
              <p className='text-muted-foreground mt-1.5 max-w-3xl text-sm leading-6'>
                {t(profile.considerationKey)}
              </p>
            </div>
          </div>
        </div>
      </section>

      {(item.source || profile.doc) && (
        <div className='-mt-2 flex flex-wrap items-center gap-x-5 gap-y-1'>
          {item.source && (
            <ComputeDetailLink
              href={item.source}
              label={t('Manufacturer specifications')}
            />
          )}
          {profile.doc && (
            <ComputeDetailLink
              href={profile.doc}
              label={t('Platform documentation')}
            />
          )}
        </div>
      )}
    </div>
  )
}
