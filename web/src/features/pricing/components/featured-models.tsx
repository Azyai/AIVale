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
import { Sparkles } from 'lucide-react'
import { memo, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { getLobeIcon } from '@/lib/lobe-icon'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { DEFAULT_TOKEN_UNIT } from '../constants'
import { useBillingTime } from '../hooks/use-billing-time'
import { MAX_FEATURED_MODELS } from '../lib/featured'
import { parseTags } from '../lib/filters'
import { getModelPriceDisplay, type ModelPriceValue } from '../lib/price-pair'
import type { PricingModel, TokenUnit } from '../types'
import { CatalogPriceRate, TaskFreeUnitsNote } from './catalog-price-discount'
import { ModelCategoryBadge } from './model-category'

export interface FeaturedModelsProps {
  models: PricingModel[]
  onModelClick: (modelName: string) => void
  tokenUnit?: TokenUnit
  priceRate?: number
  usdExchangeRate?: number
  showRechargePrice?: boolean
}

const FEATURED_TAG_COUNT = 2

function FeaturedCard({
  model,
  tokenUnit,
  showRechargePrice,
  priceRate,
  usdExchangeRate,
  onClick,
}: {
  model: PricingModel
  tokenUnit: TokenUnit
  showRechargePrice: boolean
  priceRate: number
  usdExchangeRate: number
  onClick: () => void
}) {
  const { t, i18n } = useTranslation()
  const tags = parseTags(model.tags).slice(0, FEATURED_TAG_COUNT)
  const iconKey = model.icon || model.vendor_icon
  const icon = iconKey ? getLobeIcon(iconKey, 26) : null
  const initial = model.model_name?.charAt(0).toUpperCase() || '?'
  const billingTime = useBillingTime(model.billing_expr)
  const currency = useSystemConfigStore((state) => state.config.currency)

  const priceDisplay = useMemo(
    () =>
      getModelPriceDisplay(
        model,
        {
          tokenUnit,
          showRechargePrice,
          priceRate,
          usdExchangeRate,
          now: billingTime === undefined ? undefined : new Date(billingTime),
        },
        t,
        i18n.language
      ),
    // Currency is read indirectly by the price formatter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      model,
      tokenUnit,
      showRechargePrice,
      priceRate,
      usdExchangeRate,
      billingTime,
      currency,
      t,
      i18n.language,
    ]
  )

  const priceRows = useMemo(() => {
    const rows: ({ key: string; label: string } & ModelPriceValue)[] = []
    if (priceDisplay.input) {
      rows.push({
        key: 'input',
        label: t('Input'),
        ...priceDisplay.input,
      })
    }
    if (priceDisplay.output) {
      rows.push({
        key: 'output',
        label: t('Output'),
        ...priceDisplay.output,
      })
    }
    if (rows.length === 0) {
      if (priceDisplay.request) {
        rows.push({
          key: 'request',
          label: '',
          ...priceDisplay.request,
        })
      } else if (priceDisplay.image) {
        rows.push({
          key: 'image',
          label: '',
          ...priceDisplay.image,
        })
      } else if (priceDisplay.primary) {
        rows.push({
          key: 'primary',
          ...priceDisplay.primary,
        })
      }
    }
    return rows
  }, [priceDisplay, t])

  return (
    <button
      type='button'
      onClick={onClick}
      title={model.model_name}
      className='border-border/60 bg-card/80 hover:border-border group flex w-full cursor-pointer flex-col gap-2 rounded-2xl border p-4 text-left shadow-xs backdrop-blur-sm transition-all duration-300 hover:shadow-md'
    >
      <div className='flex w-full min-w-0 items-center gap-3'>
        <div
          aria-hidden
          className='bg-muted/50 flex size-9 shrink-0 items-center justify-center rounded-lg'
        >
          {icon || (
            <span className='text-muted-foreground text-sm font-bold'>
              {initial}
            </span>
          )}
        </div>
        <div className='min-w-0 flex-1'>
          <p className='truncate font-mono text-sm leading-5 font-semibold'>
            {model.model_name}
          </p>
          {model.vendor_name && (
            <p
              className='text-muted-foreground truncate text-xs'
              title={model.vendor_name}
            >
              {model.vendor_name}
            </p>
          )}
        </div>
      </div>

      {priceDisplay.free && (
        <span className='rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400'>
          {t('Free to use')}
        </span>
      )}
      {priceRows.length > 0 && (
        <div className='border-border/60 grid w-full min-w-0 grid-cols-[repeat(auto-fit,minmax(88px,1fr))] gap-2 border-t pt-2'>
          {priceRows.map((row) => (
            <div
              key={row.key}
              role='group'
              aria-label={row.label || t('Pricing')}
              className='flex min-w-0 flex-col gap-0.5'
            >
              {row.label && (
                <span className='text-muted-foreground text-xs'>
                  {row.label}
                </span>
              )}
              <CatalogPriceRate
                formatted={row.formatted}
                unit={row.unit}
                offer={row.offer}
                className='text-primary'
              />
              {row.taskField && (
                <TaskFreeUnitsNote
                  field={row.taskField}
                  count={row.freeUnits}
                  variable={row.variableFreeUnits}
                />
              )}
            </div>
          ))}
        </div>
      )}
      {priceDisplay.unavailable && (
        <span className='text-muted-foreground text-xs'>
          {t('Unavailable')}
        </span>
      )}
      {priceDisplay.currentPeriod && (
        <span className='text-muted-foreground text-xs'>
          {t('Current period price')}
        </span>
      )}

      {(model.model_category || tags.length > 0) && (
        <div className='flex min-h-5 flex-wrap gap-1'>
          <ModelCategoryBadge category={model.model_category} />
          {tags.map((tag) => (
            <span
              key={tag}
              className='bg-primary/10 text-primary rounded-full px-2 py-0.5 text-[11px] font-medium'
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      <p className='text-muted-foreground line-clamp-2 min-h-8 text-xs leading-4 break-words'>
        {model.description || t('No description available.')}
      </p>
    </button>
  )
}

export const FeaturedModels = memo(function FeaturedModels(
  props: FeaturedModelsProps
) {
  const { t } = useTranslation()
  const tokenUnit = props.tokenUnit ?? DEFAULT_TOKEN_UNIT
  const showRechargePrice = props.showRechargePrice ?? false
  const priceRate = props.priceRate ?? 1
  const usdExchangeRate = props.usdExchangeRate ?? 1

  const featured = useMemo(
    () => props.models.slice(0, MAX_FEATURED_MODELS),
    [props.models]
  )

  if (featured.length === 0) {
    return null
  }

  return (
    <section
      aria-label={t('Featured Models')}
      className='rounded-3xl bg-gradient-to-br from-blue-500/10 via-violet-500/5 to-purple-500/10 p-4 shadow-xs backdrop-blur-sm md:p-5'
    >
      <div className='mb-3 flex items-center gap-2 px-1'>
        <Sparkles aria-hidden className='text-primary size-4' />
        <h2 className='text-foreground text-sm font-semibold'>
          {t('Featured Models')}
        </h2>
        <span className='text-muted-foreground/70 text-xs tabular-nums'>
          {t('{{count}} models', { count: featured.length })}
        </span>
      </div>

      {/* Fluid four-across grid: the cards share the strip width instead of
          holding fixed pixel widths, so MAX_FEATURED_MODELS always fit and the
          row never needs a horizontal scrollbar. */}
      <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4'>
        {featured.map((model) => (
          <FeaturedCard
            key={model.id ?? model.model_name}
            model={model}
            tokenUnit={tokenUnit}
            showRechargePrice={showRechargePrice}
            priceRate={priceRate}
            usdExchangeRate={usdExchangeRate}
            onClick={() => props.onModelClick(model.model_name)}
          />
        ))}
      </div>
    </section>
  )
})
