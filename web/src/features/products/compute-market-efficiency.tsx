import { Activity, ArrowUpRight, ChartNoAxesCombined } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import { COMPUTE_EFFICIENCY_KEYS } from './compute-market-efficiency-data'
import type { ComputeProfileId } from './compute-market-performance'

const renderScores: Partial<Record<ComputeProfileId, number>> = {
  'rtx-3090': 5779.27,
  'rtx-4090': 11678.15,
  'rtx-5090': 15078.7,
}

const inferenceRows = [
  { key: 'Batch 8 · 2,048 input / 128 output', latency: 220, output: 1030 },
  { key: 'Batch 64 · 128 input / 128 output', latency: 107, output: 8732 },
]

export function ComputeTaskEfficiency(props: { id: ComputeProfileId }) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const score = renderScores[props.id]

  return (
    <section aria-labelledby='compute-task-efficiency' className='space-y-4'>
      <div className='flex items-center gap-2.5'>
        <Activity className='text-primary size-5 shrink-0' aria-hidden='true' />
        <h3
          id='compute-task-efficiency'
          className='text-lg font-semibold tracking-tight'
        >
          {t('Task efficiency')}
        </h3>
      </div>
      <p className='text-muted-foreground max-w-3xl text-sm leading-6'>
        {t(COMPUTE_EFFICIENCY_KEYS[props.id])}
      </p>

      {props.id === 'h100' && <H100InferenceReference />}
      {score !== undefined && (
        <div className='border-border bg-card rounded-xl border p-4 sm:p-5'>
          <div className='flex flex-wrap items-center justify-between gap-4'>
            <div>
              <h4 className='text-sm font-semibold'>
                {t('Render throughput reference')}
              </h4>
              <p className='text-muted-foreground mt-1 text-xs'>
                {t('Cycles community median')} ·{' '}
                <time dateTime='2026-11-30'>2026-11-30</time>
              </p>
            </div>
            <span className='text-primary inline-flex items-center gap-2 text-lg font-semibold tabular-nums'>
              <ChartNoAxesCombined className='size-5' aria-hidden='true' />
              {formatNumber(score, locale)}
            </span>
          </div>
          <p className='text-muted-foreground mt-2 max-w-3xl text-sm leading-6'>
            {t(
              "Blender Open Data groups single-device Cycles submissions across versions and operating systems. The score is the sum of each scene's samples per minute. This is a rendering metric, separate from AI generation speed."
            )}
          </p>
          <ComputeDetailLink
            href='https://opendata.blender.org/benchmarks/query/?device_name=GeForce+RTX&group_by=device_name'
            label={t('Blender Open Data comparison')}
          />
        </div>
      )}
    </section>
  )
}

function H100InferenceReference() {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  return (
    <div className='border-border bg-card rounded-xl border p-4 sm:p-5'>
      <h4 id='compute-h100-reference' className='text-sm font-semibold'>
        {t('H100 inference reference')}
      </h4>
      <p className='text-muted-foreground mt-2 max-w-3xl text-sm leading-6'>
        {t(
          'NVIDIA measured Llama-3 8B (FP8) on one 80 GB H100 SXM in DGX H100 using TensorRT-LLM and TP1/PP1. The rows use different batch and token lengths.'
        )}
      </p>
      <table
        aria-labelledby='compute-h100-reference'
        className='mt-3 w-full table-fixed text-left text-xs sm:text-sm'
      >
        <thead className='border-border text-muted-foreground border-b'>
          <tr>
            <th scope='col' className='w-[45%] px-1 py-2 font-medium sm:px-2'>
              {t('Serving configuration')}
            </th>
            <th scope='col' className='px-1 py-2 font-medium sm:px-2'>
              {t('First-token latency')}
            </th>
            <th scope='col' className='px-1 py-2 font-medium sm:px-2'>
              {t('Aggregate throughput')}
            </th>
          </tr>
        </thead>
        <tbody className='divide-border divide-y'>
          {inferenceRows.map((row) => (
            <tr key={row.key}>
              <th scope='row' className='px-1 py-2 font-medium sm:px-2'>
                {t(row.key)}
              </th>
              <td className='px-1 py-2 font-medium tabular-nums sm:px-2'>
                {formatNumber(row.latency, locale)} ms
              </td>
              <td className='px-1 py-2 font-medium tabular-nums sm:px-2'>
                {formatNumber(row.output, locale)} tok/s
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ComputeDetailLink
        href='https://docs.nvidia.com/gh200-superchip-benchmark-guide.pdf#page=13'
        label={t('NVIDIA benchmark methodology')}
      />
    </div>
  )
}

export function ComputeDetailLink(props: { href: string; label: string }) {
  return (
    <a
      href={props.href}
      target='_blank'
      rel='noreferrer'
      className='text-primary focus-visible:ring-ring inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none'
    >
      {props.label}
      <ArrowUpRight aria-hidden='true' className='size-4 shrink-0' />
    </a>
  )
}
