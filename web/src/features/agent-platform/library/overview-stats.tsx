import { Link } from '@tanstack/react-router'
import { ArrowUpRight, Layers3 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/error-state'
import { Skeleton } from '@/components/ui/skeleton'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import { resourceLabels } from './catalog'
import { useResourceOverviewMetrics } from './overview-metrics'
import { resourceKinds, resourcePresentation } from './presentation'
import { ResourceIcon } from './resource-icon'

export function ResourceOverviewStats() {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const metrics = useResourceOverviewMetrics()

  return (
    <aside
      aria-labelledby='resource-counts-heading'
      className='resource-overview-index'
    >
      <div className='resource-overview-index-header'>
        <div className='flex min-w-0 items-center gap-3'>
          <Layers3
            className='size-5 shrink-0 text-[var(--resource-index-muted)]'
            aria-hidden='true'
          />
          <h2 id='resource-counts-heading' className='font-semibold'>
            {t('Public resource collection')}
          </h2>
        </div>
        <span
          className='resource-overview-total'
          aria-label={t('Total public resources')}
        >
          {metrics.data ? formatNumber(metrics.data.total, locale) : '—'}
        </span>
      </div>
      <nav
        aria-label={t('Resource categories')}
        className='resource-overview-index-links'
      >
        {resourceKinds.map((kind) => (
          <Link
            key={kind}
            to='/resources/$kind'
            params={{ kind }}
            data-kind={kind}
            className='resource-overview-index-link'
          >
            <ResourceIcon kind={kind} size='lg' />
            <span className='min-w-0'>
              <span className='block font-semibold'>
                {t(resourceLabels[kind])}
              </span>
              <span className='resource-overview-index-role'>
                {t(resourcePresentation[kind].role)}
              </span>
            </span>
            <span className='resource-overview-index-count'>
              {metrics.data && formatNumber(metrics.data[kind], locale)}
              {metrics.isPending && (
                <Skeleton className='h-5 w-7 bg-white/15 motion-reduce:animate-none' />
              )}
            </span>
            <ArrowUpRight
              className='size-4 text-[var(--resource-index-muted)]'
              aria-hidden='true'
            />
          </Link>
        ))}
      </nav>

      {metrics.isError && (
        <ErrorState
          title={t('Resource counts are unavailable')}
          description={t(
            'You can still explore the resource capabilities below.'
          )}
          onRetry={() => void metrics.refetch()}
          className='resource-overview-index-error min-h-0'
        />
      )}
      {!metrics.isError && (
        <div className='resource-overview-index-footer' aria-live='polite'>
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
          <p>{t('Current catalog totals. Private resources are excluded.')}</p>
        </div>
      )}
    </aside>
  )
}
