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
import { MODEL_LIST_PRICE_UNITS } from '@/features/model-pricing/list-prices'

import {
  SORT_OPTIONS,
  FILTER_ALL,
  MODALITIES,
  MODEL_MODALITIES,
  QUOTA_TYPES,
  QUOTA_TYPE_VALUES,
  ENDPOINT_TYPES,
  type ModelCategoryFilter,
  type ModelPricingCategory,
} from '../constants'
import type { Modality, ModelModality, PricingModel } from '../types'
import { getCatalogBillingTypes } from './billing-mode'
import {
  getDynamicDisplayGroupRatio,
  getDynamicPriceEntries,
  getDynamicPricingSummary,
  getDynamicPricingTiers,
  isDynamicPricingModel,
  isTaskPricingTier,
  isUnconfiguredTaskUsageModel,
  type DynamicPriceOptions,
} from './dynamic-price'
import {
  dynamicModelListDiscount,
  getComparableModelListRates,
  modelListDiscount,
  videoCatalogPrice,
} from './model-discount'
import { withPluginPricing } from './plugin-pricing'

// ----------------------------------------------------------------------------
// Filter Utilities
// ----------------------------------------------------------------------------

/**
 * Filter models by search query
 */
export function filterBySearch(
  models: PricingModel[],
  query: string
): PricingModel[] {
  if (!query) return models

  const lowerQuery = query.toLowerCase()
  return models.filter(
    (m) =>
      m.model_name?.toLowerCase().includes(lowerQuery) ||
      m.description?.toLowerCase().includes(lowerQuery) ||
      m.tags?.toLowerCase().includes(lowerQuery) ||
      m.vendor_name?.toLowerCase().includes(lowerQuery)
  )
}

/**
 * Filter models by vendor
 */
export function filterByVendor(
  models: PricingModel[],
  vendor: string
): PricingModel[] {
  if (vendor === FILTER_ALL) return models
  return models.filter((m) => m.vendor_name === vendor)
}

/**
 * Filter models by group
 */
export function filterByGroup(
  models: PricingModel[],
  group: string
): PricingModel[] {
  if (group === FILTER_ALL) return models
  return models.filter((m) => m.enable_groups?.includes(group))
}

/**
 * Filter models by quota type
 */
export function filterByQuotaType(
  models: PricingModel[],
  quotaType: string
): PricingModel[] {
  if (quotaType === QUOTA_TYPES.ALL) return models
  const type =
    quotaType === QUOTA_TYPES.TOKEN || quotaType === QUOTA_TYPES.TASK
      ? quotaType
      : QUOTA_TYPES.REQUEST
  return models.filter((model) => getCatalogBillingTypes(model)[type])
}

/**
 * Filter models by endpoint type
 */
export function filterByEndpointType(
  models: PricingModel[],
  endpointType: string
): PricingModel[] {
  if (endpointType === ENDPOINT_TYPES.ALL) return models
  return models.filter((m) =>
    m.supported_endpoint_types?.includes(endpointType)
  )
}

// Older servers expose the input and output declarations separately.
export function catalogModalities(items?: readonly Modality[]): Modality[] {
  if (!Array.isArray(items)) return []
  return MODALITIES.filter((item) => items.includes(item))
}

type ModalitySource = Pick<
  PricingModel,
  'modality' | 'input_modalities' | 'output_modalities'
>

export function modelModality(model: ModalitySource): ModelModality {
  if (model.modality && MODEL_MODALITIES.includes(model.modality)) {
    return model.modality
  }
  const outputs = catalogModalities(model.output_modalities)
  const inputs = catalogModalities(model.input_modalities)
  if (
    outputs.length > 1 ||
    (outputs[0] === 'text' && inputs.some((value) => value !== 'text')) ||
    (!outputs.length && inputs.length > 1)
  ) {
    return 'multimodal'
  }
  return outputs[0] ?? 'text'
}

export function catalogCategory(model: PricingModel): ModelPricingCategory {
  // Preserve inferred categories for legacy generation plugins, embeddings
  // and rerankers when the new API only supplied its default 'text' value.
  if (
    model.model_category &&
    (!model.modality ||
      (model.modality === 'text' && model.modality_configured === false)) &&
    !model.output_modalities?.length &&
    (model.input_modalities?.length ?? 0) < 2
  ) {
    return model.model_category
  }
  return modelModality(model)
}

// Keep the advertised routes visible, but don't recommend a generation
// request that contradicts the model's declared outputs.
export function sampleEndpointTypes(model: PricingModel): string[] {
  const types = model.supported_endpoint_types ?? []
  const declared = model.modality_configured !== false && model.modality
  if (declared === 'multimodal') return types
  const outputs = declared
    ? [declared]
    : catalogModalities(model.output_modalities)
  if (!outputs.length) return types
  return types.filter((type) => {
    if (type === ENDPOINT_TYPES.IMAGE_GENERATION) {
      return outputs.includes('image')
    }
    if (type === ENDPOINT_TYPES.OPENAI_VIDEO) return outputs.includes('video')
    return true
  })
}

/**
 * Coarse price filtering uses the lowest configured input-token rate or
 * fixed call rate before group multipliers.
 */
export function getModelBasePrice(model: PricingModel): number {
  if (model.video_pricing?.tiers.length) {
    return Math.min(...model.video_pricing.tiers.map((tier) => tier.price))
  }
  const input: number[] = []
  const fixed: number[] = []
  for (const tier of getDynamicPricingTiers(model)) {
    if (isTaskPricingTier(tier)) continue
    const rate =
      tier.billingUnit === 'request'
        ? tier.fixedPrice
        : (tier.inputPrice ?? tier.outputPrice)
    if (typeof rate !== 'number' || !Number.isFinite(rate)) continue
    if (tier.billingUnit === 'request') fixed.push(rate)
    else input.push(rate)
  }
  if (input.length > 0) return Math.min(...input)
  if (fixed.length > 0) return Math.min(...fixed)
  return model.quota_type === QUOTA_TYPE_VALUES.TOKEN
    ? model.model_ratio * 2
    : model.model_price || 0
}

/** Avoid treating a missing expression rate, or a paid tier, as free. */
export function isCatalogModelFree(model: PricingModel): boolean {
  if (model.video_pricing?.tiers.length) {
    return model.video_pricing.tiers.every((tier) => tier.price === 0)
  }
  if (model.billing_plugin_variants?.length) {
    return model.billing_plugin_variants.every((variant) =>
      isCatalogModelFree(withPluginPricing(model, variant))
    )
  }
  if (!isDynamicPricingModel(model)) {
    return !isUnconfiguredTaskUsageModel(model) && getModelBasePrice(model) <= 0
  }
  const tiers = getDynamicPricingTiers(model)
  if (tiers.length === 0) return false
  return tiers.every((tier) => {
    if (isTaskPricingTier(tier)) {
      return (
        tier.constant === 0 &&
        Object.values(tier.unitPrices).every((price) => price === 0)
      )
    }
    const rates = getDynamicPriceEntries(tier, { tokenUnit: 'M' })
    return rates.length > 0 && rates.every((rate) => rate.value === 0)
  })
}

function hasVisibleCatalogOffer(
  model: PricingModel,
  selectedGroup?: string,
  now?: Date
): boolean {
  if (!model.video_pricing?.tiers.length && !model.model_list_prices) {
    return false
  }
  const options: DynamicPriceOptions = {
    tokenUnit: 'M',
    now,
    groupRatioMultiplier: getDynamicDisplayGroupRatio(model, selectedGroup),
  }
  if (model.video_pricing?.tiers.length) {
    return Boolean(videoCatalogPrice(model.video_pricing, options)?.offer)
  }
  if (isUnconfiguredTaskUsageModel(model)) return false
  const summary = getDynamicPricingSummary(model, options)
  const rates = getComparableModelListRates(model, summary)
  if (summary) {
    return summary.primaryEntries.some(
      (entry) =>
        dynamicModelListDiscount(model, rates, entry, options) !== undefined
    )
  }
  return MODEL_LIST_PRICE_UNITS.some(
    (unit) => modelListDiscount(model, rates, unit, options) !== undefined
  )
}

/**
 * Sort models by specified option
 */
export function sortModels(
  models: PricingModel[],
  sortBy: string,
  selectedGroup?: string,
  now?: Date
): PricingModel[] {
  const sorted = [...models]
  if (sortBy === SORT_OPTIONS.PRICE_LOW || sortBy === SORT_OPTIONS.PRICE_HIGH) {
    const prices = new Map(
      sorted.map((model) => [model, getModelBasePrice(model)])
    )
    const direction = sortBy === SORT_OPTIONS.PRICE_LOW ? 1 : -1
    return sorted.sort(
      (a, b) => ((prices.get(a) ?? 0) - (prices.get(b) ?? 0)) * direction
    )
  }

  if (sortBy !== SORT_OPTIONS.OFFERS_FIRST && sortBy !== SORT_OPTIONS.NAME) {
    return sorted
  }

  const offers = new Set(
    sortBy === SORT_OPTIONS.OFFERS_FIRST
      ? sorted.filter((model) =>
          hasVisibleCatalogOffer(model, selectedGroup, now)
        )
      : []
  )
  return sorted.sort((a, b) => {
    const offerOrder = Number(offers.has(b)) - Number(offers.has(a))
    return offerOrder || (a.model_name || '').localeCompare(b.model_name || '')
  })
}

/**
 * Filter models by a [min, max] price range in raw price units.
 * Undefined bounds are treated as open ends.
 */
export function filterByPriceRange(
  models: PricingModel[],
  range?: [number, number]
): PricingModel[] {
  if (!range) return models
  const [min, max] = range
  if ((min == null || min <= 0) && (max == null || !Number.isFinite(max))) {
    return models
  }
  return models.filter((m) => {
    const price = getModelBasePrice(m)
    return (
      (min == null || min <= 0 || price >= min - 1e-9) &&
      (max == null || !Number.isFinite(max) || price <= max + 1e-9)
    )
  })
}

/**
 * Filter models to only those usable at zero cost (ratio or price of 0).
 */
export function filterByFree(
  models: PricingModel[],
  freeOnly: boolean
): PricingModel[] {
  if (!freeOnly) return models
  return models.filter(isCatalogModelFree)
}

/**
 * Apply all filters and sorting to models
 */
export function filterAndSortModels(
  models: PricingModel[],
  filters: {
    search: string
    category?: ModelCategoryFilter
    vendor: string
    group: string
    quotaType: string
    endpointType: string
    tag: string
    sortBy: string
    priceRange?: [number, number]
    freeOnly?: boolean
    now?: Date
  }
): PricingModel[] {
  let result = filterBySearch(models, filters.search)
  if (filters.category && filters.category !== FILTER_ALL) {
    result = result.filter(
      (model) => catalogCategory(model) === filters.category
    )
  }
  result = filterByVendor(result, filters.vendor)
  result = filterByGroup(result, filters.group)
  result = filterByQuotaType(result, filters.quotaType)
  result = filterByEndpointType(result, filters.endpointType)
  result = filterByTag(result, filters.tag)
  result = filterByPriceRange(result, filters.priceRange)
  result = filterByFree(result, filters.freeOnly ?? false)
  result = sortModels(
    result,
    filters.sortBy,
    filters.group === FILTER_ALL ? undefined : filters.group,
    filters.now
  )

  return result
}

/**
 * Parse tags from comma-separated string
 */
export function parseTags(tagsString?: string): string[] {
  if (!tagsString) return []
  return tagsString
    .split(/[,;|\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)
}

/**
 * Extract all unique tags from models
 */
export function extractAllTags(models: PricingModel[]): string[] {
  const tagSet = new Set<string>()

  models.forEach((model) => {
    if (model.tags) {
      const tags = parseTags(model.tags)
      tags.forEach((tag) => {
        tagSet.add(tag.toLowerCase())
      })
    }
  })

  return [...tagSet].sort((a, b) => a.localeCompare(b))
}

/**
 * Filter models by tag
 */
export function filterByTag(
  models: PricingModel[],
  tag: string
): PricingModel[] {
  if (tag === FILTER_ALL) return models

  const tagLower = tag.toLowerCase()
  return models.filter((m) => {
    if (!m.tags) return false
    const modelTags = parseTags(m.tags).map((t) => t.toLowerCase())
    return modelTags.includes(tagLower)
  })
}
