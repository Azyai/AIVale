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

import type { VideoPricingConfig } from '@/features/model-pricing/video-pricing'

import {
  formatTaskUsageUnitPrice,
  type DynamicPriceOptions,
} from '../lib/dynamic-price'
import { catalogPriceDiscount, videoCatalogPrice } from '../lib/model-discount'
import {
  CatalogPriceDiscount,
  CatalogPriceRate,
} from './catalog-price-discount'

function durationRange(min: number, max: number): string {
  return min === max ? String(min) : `${min}–${max}`
}

export function VideoCatalogPriceSummary(props: {
  pricing: VideoPricingConfig
  options: DynamicPriceOptions
}) {
  const { t } = useTranslation()
  const tiers = props.pricing.tiers
  const price = videoCatalogPrice(props.pricing, props.options)
  if (!price) return null
  const shownTiers = price.referenceTier ? [price.referenceTier] : tiers
  const resolution = shownTiers[0].resolution
  const singleResolution = shownTiers.every(
    (tier) => tier.resolution === resolution
  )
  const specifications =
    singleResolution && shownTiers.length <= 3
      ? `${shownTiers
          .map((tier) => durationRange(tier.min_seconds, tier.max_seconds))
          .join(' / ')} ${t('s')} · ${resolution}`
      : t('{{count}} tiers', { count: shownTiers.length })
  return (
    <span className='col-span-full flex min-w-0 flex-col gap-1'>
      <CatalogPriceRate
        formatted={
          price.referenceTier
            ? t('From {{price}}', { price: price.formatted })
            : price.formatted
        }
        unit={t('request')}
        offer={price.offer}
      />
      <span className='text-muted-foreground text-xs tabular-nums'>
        {specifications}
      </span>
    </span>
  )
}

export function VideoCatalogPriceTable(props: {
  pricing: VideoPricingConfig
  options: DynamicPriceOptions
}) {
  const { t } = useTranslation()
  const format = (price: number) =>
    formatTaskUsageUnitPrice(price, props.options)
  return (
    <table className='w-full table-fixed border-collapse text-start text-sm'>
      <caption className='sr-only'>{t('Video generation pricing')}</caption>
      <thead className='text-muted-foreground text-xs'>
        <tr className='border-b'>
          <th scope='col' className='w-1/4 py-2 pe-2 text-start font-medium'>
            {t('Resolution')}
          </th>
          <th scope='col' className='w-1/4 py-2 pe-2 text-start font-medium'>
            {t('Duration')}
          </th>
          <th scope='col' className='py-2 text-end font-medium'>
            {t('Price per video')}
          </th>
        </tr>
      </thead>
      <tbody className='divide-y'>
        {props.pricing.tiers.map((tier) => (
          <tr
            key={`${tier.resolution}-${tier.min_seconds}-${tier.max_seconds}`}
          >
            <th
              scope='row'
              className='py-2.5 pe-2 text-start font-medium break-words'
            >
              {tier.resolution}
            </th>
            <td className='py-2.5 pe-2 tabular-nums'>
              {durationRange(tier.min_seconds, tier.max_seconds)} {t('s')}
            </td>
            <td className='py-2.5 text-end align-middle'>
              <span className='flex min-w-0 flex-col items-end gap-1'>
                <span className='font-semibold break-all tabular-nums'>
                  {format(tier.price)}
                </span>
                <CatalogPriceDiscount
                  showOriginalLabel
                  offer={catalogPriceDiscount(
                    tier.original_price,
                    tier.price,
                    format
                  )}
                />
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
