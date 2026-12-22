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
import {
  priceSavings,
  type ModelListPrices,
  type ModelListPriceUnit,
} from '@/features/model-pricing/list-prices'
import type { VideoPricingConfig } from '@/features/model-pricing/video-pricing'

import { QUOTA_TYPE_VALUES } from '../constants'
import type { PricingModel } from '../types'
import {
  formatDynamicUnitPrice,
  formatTaskUsageUnitPrice,
  getDynamicPriceEntries,
  type DynamicPriceEntry,
  type DynamicPriceOptions,
  type DynamicPricingSummary,
} from './dynamic-price'

function entryListUnit(
  entry: DynamicPriceEntry
): ModelListPriceUnit | undefined {
  if (entry.unit === 'token' && entry.field === 'inputPrice') return 'input'
  if (entry.unit === 'token' && entry.field === 'outputPrice') return 'output'
  if (entry.unit === 'request' && entry.field === 'fixedPrice') return 'request'
  if (entry.unit === 'image' && entry.field === 'fixedPrice') return 'image'
  return undefined
}

export function getComparableModelListRates(
  model: PricingModel,
  summary?: DynamicPricingSummary | null
): ModelListPrices {
  if (model.video_pricing?.tiers.length) return {}
  if (!summary) {
    if (model.billing_mode === 'tiered_expr') return {}
    if (model.quota_type === QUOTA_TYPE_VALUES.REQUEST) {
      return typeof model.model_price === 'number' &&
        Number.isFinite(model.model_price)
        ? { request: model.model_price }
        : {}
    }
    const input = model.model_ratio * 2
    const output = input * model.completion_ratio
    return {
      ...(Number.isFinite(input) ? { input } : {}),
      ...(Number.isFinite(output) ? { output } : {}),
    }
  }
  if (
    summary.isSpecialExpression ||
    summary.isTaskUsage ||
    summary.hasRequestRules ||
    summary.providerCount
  ) {
    return {}
  }
  const rates = new Map<ModelListPriceUnit, Set<number>>()
  for (const tier of summary.tiers) {
    for (const entry of getDynamicPriceEntries(tier, { tokenUnit: 'M' })) {
      const unit = entryListUnit(entry)
      if (!unit) continue
      const prices = rates.get(unit) ?? new Set()
      prices.add(entry.value)
      rates.set(unit, prices)
    }
  }
  const comparable: ModelListPrices = {}
  for (const entry of summary.primaryEntries) {
    const unit = entryListUnit(entry)
    if (unit && !entry.formattedRange && rates.get(unit)?.size === 1) {
      comparable[unit] = entry.value
    }
  }
  return comparable
}

export type CatalogPriceComparison = { original: string; savings?: number }
export type CatalogPriceDiscount = { original: string; savings: number }

function catalogPriceComparison(
  original: number | undefined,
  current: number | undefined,
  format: (amount: number) => string
): CatalogPriceComparison | undefined {
  if (
    original === undefined ||
    current === undefined ||
    !Number.isFinite(original) ||
    !Number.isFinite(current) ||
    original < 0 ||
    current < 0
  ) {
    return undefined
  }
  const formattedOriginal = format(original)
  const savings =
    formattedOriginal === format(current)
      ? undefined
      : priceSavings(original, current)
  return savings === undefined
    ? { original: formattedOriginal }
    : { original: formattedOriginal, savings }
}

function genuineDiscount(
  comparison: CatalogPriceComparison | undefined
): CatalogPriceDiscount | undefined {
  if (comparison?.savings === undefined) return undefined
  return { original: comparison.original, savings: comparison.savings }
}

export function catalogPriceDiscount(
  original: number | undefined,
  current: number | undefined,
  format: (amount: number) => string
): CatalogPriceDiscount | undefined {
  return genuineDiscount(catalogPriceComparison(original, current, format))
}

export function modelListPriceComparison(
  model: PricingModel,
  rates: ModelListPrices,
  unit: ModelListPriceUnit,
  options: DynamicPriceOptions
): CatalogPriceComparison | undefined {
  if (unit === 'input' || unit === 'output') {
    const current = rates[unit]
    return current === undefined
      ? undefined
      : tokenTierPriceComparison(
          model.model_list_prices?.[unit],
          current,
          options
        )
  }
  return catalogPriceComparison(
    model.model_list_prices?.[unit],
    rates[unit],
    (amount) => formatTaskUsageUnitPrice(amount, options)
  )
}

export function dynamicModelListPriceComparison(
  model: PricingModel,
  rates: ModelListPrices,
  entry: DynamicPriceEntry,
  options: DynamicPriceOptions
): CatalogPriceComparison | undefined {
  if (entry.variable) {
    return tokenTierPriceComparison(
      entry.tokenOriginalPrice,
      entry.value,
      options
    )
  }
  if (entry.taskOriginalPrice !== undefined) {
    return taskTierPriceComparison(
      entry.taskOriginalPrice,
      entry.value,
      options
    )
  }
  const unit = entryListUnit(entry)
  return unit
    ? modelListPriceComparison(model, rates, unit, options)
    : undefined
}

export function tokenTierPriceComparison(
  original: number | undefined,
  sellingPrice: number,
  options: DynamicPriceOptions
): CatalogPriceComparison | undefined {
  return catalogPriceComparison(
    original,
    sellingPrice * (options.groupRatioMultiplier ?? 1),
    (amount) =>
      formatDynamicUnitPrice(amount, { ...options, groupRatioMultiplier: 1 })
  )
}

/** A catalog original is the published unit rate; only the selling price is group-adjusted. */
export function taskTierPriceComparison(
  original: number | undefined,
  sellingPrice: number,
  options: DynamicPriceOptions
): CatalogPriceComparison | undefined {
  return catalogPriceComparison(
    original,
    sellingPrice * (options.groupRatioMultiplier ?? 1),
    (amount) =>
      formatTaskUsageUnitPrice(amount, { ...options, groupRatioMultiplier: 1 })
  )
}

export function modelListDiscount(
  model: PricingModel,
  rates: ModelListPrices,
  unit: ModelListPriceUnit,
  options: DynamicPriceOptions
): CatalogPriceDiscount | undefined {
  return genuineDiscount(modelListPriceComparison(model, rates, unit, options))
}

export function dynamicModelListDiscount(
  model: PricingModel,
  rates: ModelListPrices,
  entry: DynamicPriceEntry,
  options: DynamicPriceOptions
): CatalogPriceDiscount | undefined {
  return genuineDiscount(
    dynamicModelListPriceComparison(model, rates, entry, options)
  )
}

export function videoCatalogPrice(
  pricing: VideoPricingConfig,
  options: DynamicPriceOptions
):
  | {
      formatted: string
      free: boolean
      offer?: CatalogPriceDiscount
      referenceTier?: VideoPricingConfig['tiers'][number]
    }
  | undefined {
  const tiers = pricing.tiers
  if (!tiers.length) return undefined
  const min = Math.min(...tiers.map((tier) => tier.price))
  const max = Math.max(...tiers.map((tier) => tier.price))
  const format = (price: number) => formatTaskUsageUnitPrice(price, options)
  const sameOriginal = tiers.every(
    (tier) => tier.original_price === tiers[0].original_price
  )
  const cheapest = tiers.filter((tier) => tier.price === min)
  if (min !== max && cheapest.length === 1) {
    const referenceTier = cheapest[0]
    const offer = catalogPriceDiscount(
      referenceTier.original_price,
      min,
      format
    )
    if (offer) {
      return { formatted: format(min), free: false, offer, referenceTier }
    }
  }
  return {
    formatted: min === max ? format(min) : `${format(min)} – ${format(max)}`,
    free: max === 0,
    offer:
      min === max && sameOriginal
        ? catalogPriceDiscount(tiers[0].original_price, min, format)
        : undefined,
  }
}
