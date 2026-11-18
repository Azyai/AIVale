import { Link } from '@tanstack/react-router'
import { ArrowUpRight, BookOpen, Plug, Wrench } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/error-state'
import { Skeleton } from '@/components/ui/skeleton'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import { useResourceOverviewMetrics } from './overview-metrics'

const categories = [
  {
    kind: 'skill',
    title: 'Skills',
    role: 'Reusable methods',
    icon: BookOpen,
    color: 'text-blue-700 dark:text-blue-300',
  },
  {
    kind: 'tool',
    title: 'Tools',
    role: 'Precise operations',
    icon: Wrench,
    color: 'text-amber-800 dark:text-amber-300',
  },
  {
    kind: 'mcp',
    title: 'MCP',
    role: 'Service connections',
    icon: Plug,
    color: 'text-emerald-800 dark:text-emerald-300',
  },
] as const

export function ResourceOverviewStats() {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const metrics = useResourceOverviewMetrics()
  return (
    <aside
      aria-labelledby='resource-counts-heading'
      className='bg-card/80 rounded-2xl border p-6 sm:p-7'
    >
      <div className='flex items-end justify-between gap-4'>
        <div>
          <h2 id='resource-counts-heading' className='text-lg font-semibold'>
            {t('Public resource collection')}
          </h2>
          <p className='text-muted-foreground mt-1 text-xs leading-relaxed'>
            {t('Current catalog totals. Private resources are excluded.')}
          </p>
        </div>
        <div
          className='shrink-0 text-5xl leading-none font-semibold tracking-tight tabular-nums'
          aria-label={t('Total public resources')}
        >
          {metrics.data ? (
            formatNumber(metrics.data.total, locale)
          ) : (
            <span aria-hidden='true'>—</span>
          )}
        </div>
      </div>
      {metrics.isError && (
        <ErrorState
          title={t('Resource counts are unavailable')}
          description={t(
            'You can still explore the resource capabilities below.'
          )}
          onRetry={() => void metrics.refetch()}
          className='mt-5 min-h-0 border-0 p-2'
        />
      )}
      {!metrics.isError && (
        <>
          <nav aria-label={t('Resource categories')} className='mt-6 border-t'>
            {categories.map((category) => {
              const Icon = category.icon
              return (
                <Link
                  key={category.kind}
                  to='/resources/$kind'
                  params={{ kind: category.kind }}
                  className='group focus-visible:ring-ring flex min-h-20 items-center gap-3 border-b py-4 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset'
                >
                  <Icon
                    className={`size-5 shrink-0 ${category.color}`}
                    aria-hidden='true'
                  />
                  <div className='flex-1'>
                    <p className='font-semibold'>{category.title}</p>
                    <p className='text-muted-foreground mt-1 text-xs'>
                      {t(category.role)}
                    </p>
                  </div>
                  <span className='text-2xl font-medium tabular-nums'>
                    {metrics.data ? (
                      formatNumber(metrics.data[category.kind], locale)
                    ) : (
                      <Skeleton className='h-7 w-8 motion-reduce:animate-none' />
                    )}
                  </span>
                  <ArrowUpRight
                    className='text-muted-foreground group-hover:text-foreground ml-1 size-4 transition-colors motion-reduce:transition-none'
                    aria-hidden='true'
                  />
                </Link>
              )
            })}
          </nav>
          <div
            className='text-muted-foreground mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs'
            aria-live='polite'
          >
            {metrics.data ? (
              <>
                <span>
                  {t('Official: {{total}}', {
                    total: formatNumber(metrics.data.official, locale),
                  })}
                </span>
                <span>
                  {t('Personal uploads: {{total}}', {
                    total: formatNumber(metrics.data.community, locale),
                  })}
                </span>
              </>
            ) : (
              <span>{t('Loading resource counts…')}</span>
            )}
          </div>
        </>
      )}
    </aside>
  )
}
