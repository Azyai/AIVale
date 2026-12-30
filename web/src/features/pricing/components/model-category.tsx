import { useTranslation } from 'react-i18next'

import { PillTabs } from '@/components/pill-tabs'
import { StatusBadge } from '@/components/status-badge'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import {
  FILTER_ALL,
  MODEL_CATEGORY_LABELS,
  MODEL_PRICING_CATEGORIES,
  type ModelCategoryFilter,
  type ModelPricingCategory,
} from '../constants'

export function ModelCategoryBadge(props: { category?: ModelPricingCategory }) {
  const { t } = useTranslation()
  if (!props.category) return null
  return (
    <StatusBadge
      label={t(MODEL_CATEGORY_LABELS[props.category])}
      copyable={false}
      className='bg-muted text-foreground text-xs'
    />
  )
}

export function ModelCategoryTabs(props: {
  counts: Partial<Record<ModelPricingCategory, number>>
  total: number
  value: ModelCategoryFilter
  onChange: (category: ModelCategoryFilter) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  return (
    <PillTabs
      aria-label={t('Modality')}
      size='sm'
      className='max-w-full flex-wrap rounded-2xl'
      value={props.value}
      onChange={props.onChange}
      options={[
        {
          value: FILTER_ALL,
          label: `${t('All Models')} (${formatNumber(props.total, locale)})`,
        },
        ...MODEL_PRICING_CATEGORIES.map((category) => ({
          value: category,
          label: `${t(MODEL_CATEGORY_LABELS[category])} (${formatNumber(props.counts[category] ?? 0, locale)})`,
        })),
      ]}
    />
  )
}
