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
import type { PricingModel } from '../types'
import {
  getDynamicPricingTiers,
  hasTaskUsageSchema,
  isDynamicPricingModel,
} from './dynamic-price'
import { isTokenBasedModel } from './model-helpers'
import { withPluginPricing } from './plugin-pricing'

export type BillingModeLabelKey =
  | 'Per Request'
  | 'Dynamic Pricing'
  | 'Token-based'
  | 'Task billing'
  | 'Video generation pricing'

export function getCatalogBillingTypes(model: PricingModel): {
  token: boolean
  request: boolean
  task: boolean
} {
  if (model.video_pricing?.tiers.length) {
    return { token: false, request: true, task: true }
  }
  if (model.billing_plugin_variants?.length) {
    const variants = model.billing_plugin_variants.map((variant) =>
      getCatalogBillingTypes(withPluginPricing(model, variant))
    )
    return {
      token: variants.some((type) => type.token),
      request: variants.some((type) => type.request),
      task: variants.some((type) => type.task),
    }
  }
  const task = hasTaskUsageSchema(model)
  const tiers = getDynamicPricingTiers(model)
  if (tiers.length === 0) {
    const token = isTokenBasedModel(model)
    return { token: token && !task, request: !token && !task, task }
  }
  return {
    token: tiers.some(
      (tier) => !('unitPrices' in tier) && tier.billingUnit !== 'request'
    ),
    request: tiers.some(
      (tier) => !('unitPrices' in tier) && tier.billingUnit === 'request'
    ),
    task,
  }
}

export function getBillingModeLabelKey(
  model: PricingModel
): BillingModeLabelKey {
  if (model.video_pricing?.tiers.length) return 'Video generation pricing'
  if (isDynamicPricingModel(model)) {
    const types = getCatalogBillingTypes(model)
    if (types.request && !types.token) return 'Per Request'
  }
  // Task-usage models badge as one business category; the metering unit
  // ($/1M token, $/credit, $/second) is already carried by the price line.
  if (hasTaskUsageSchema(model)) return 'Task billing'
  if (isDynamicPricingModel(model)) return 'Dynamic Pricing'
  if (isTokenBasedModel(model)) return 'Token-based'
  return 'Per Request'
}
