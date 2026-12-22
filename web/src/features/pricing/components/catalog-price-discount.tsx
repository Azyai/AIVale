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

import { formatPriceSavings } from '@/features/model-pricing/list-prices'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

import type { CatalogPriceComparison } from '../lib/model-discount'

export function CatalogPriceDiscount(props: {
  offer?: CatalogPriceComparison
  showOriginalLabel?: boolean
}) {
  const { t, i18n } = useTranslation()
  if (!props.offer) return null
  const { original, savings } = props.offer
  const discounted = savings !== undefined

  return (
    <span className='flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-xs tabular-nums'>
      <span className='text-muted-foreground flex min-w-0 flex-wrap items-baseline gap-x-1'>
        <span
          className={
            discounted && !props.showOriginalLabel ? 'sr-only' : undefined
          }
        >
          {t('Original price')}
        </span>{' '}
        <s className='[overflow-wrap:anywhere]'>{original}</s>
      </span>
      {discounted && (
        <span className='rounded-sm bg-emerald-500/10 px-1.5 py-0.5 font-medium text-emerald-700 dark:text-emerald-300'>
          {t('{{savings}} off', {
            savings: formatPriceSavings(savings, i18n.language),
            discount: formatNumber(
              (1 - savings) * 10,
              toIntlLocale(i18n.language)
            ),
          })}
        </span>
      )}
    </span>
  )
}

export function CatalogPriceRate(props: {
  formatted: string
  unit: string
  offer?: CatalogPriceComparison
  className?: string
}) {
  const { t } = useTranslation()

  return (
    <span className='flex min-w-0 flex-col gap-0.5'>
      <span className='flex min-w-0 flex-wrap items-baseline gap-x-1'>
        {props.offer && (
          <span className='text-muted-foreground text-xs'>
            {t('Catalog current price')}{' '}
          </span>
        )}
        <span
          className={cn(
            'text-sm font-semibold tabular-nums [overflow-wrap:anywhere]',
            props.className
          )}
        >
          {props.formatted}
        </span>
        <span className='text-muted-foreground text-xs whitespace-nowrap'>
          {' '}
          / {props.unit}
        </span>
      </span>
      <CatalogPriceDiscount offer={props.offer} showOriginalLabel />
    </span>
  )
}

export function TaskFreeUnitsNote(props: {
  field: string
  count?: number
  variable?: boolean
}) {
  const { t } = useTranslation()
  if (!props.count && !props.variable) return null
  let label = t('See included units in pricing details')
  if (!props.variable && props.count) {
    label =
      props.field === 'input_images' && props.count === 1
        ? t('First reference image free per request')
        : t('Free units per request: {{count}}', { count: props.count })
  }
  return (
    <span className='text-muted-foreground block text-xs font-normal'>
      {label}
    </span>
  )
}
