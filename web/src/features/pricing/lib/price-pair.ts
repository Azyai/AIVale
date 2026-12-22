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
import { QUOTA_TYPE_VALUES } from '../constants'
import type { PricingModel, TokenUnit } from '../types'
import {
  getDynamicDisplayGroupRatio,
  getDynamicPriceUnitLabelKey,
  getDynamicPricingSummary,
  isUnconfiguredTaskUsageModel,
} from './dynamic-price'
import {
  dynamicModelListPriceComparison,
  getComparableModelListRates,
  modelListPriceComparison,
  videoCatalogPrice,
  type CatalogPriceComparison,
} from './model-discount'
import { formatPrice, formatRequestPrice } from './price'
import { taskPriceLabel, taskUsageUnitLabel } from './task-price-display'

export type ModelPriceValue = {
  /** Currency-formatted price string. */
  formatted: string
  /** Localized unit label (e.g. "1M", "request"). */
  unit: string
  offer?: CatalogPriceComparison
  freeUnits?: number
  variableFreeUnits?: boolean
  taskField?: string
}

export type ModelPriceDisplay = {
  currentPeriod?: boolean
  /** Model is usable at zero cost — render a free badge instead of prices. */
  free: boolean
  /** Price cannot be determined (special/unconfigured expressions). */
  unavailable: boolean
  input?: ModelPriceValue
  output?: ModelPriceValue
  request?: ModelPriceValue
  image?: ModelPriceValue
  /** Fallback single row for task-usage style billing (label pre-localized). */
  primary?: { label: string } & ModelPriceValue
}

export type ModelPriceDisplayOptions = {
  tokenUnit: TokenUnit
  showRechargePrice?: boolean
  priceRate?: number
  usdExchangeRate?: number
  /** Evaluation time for time-tiered expressions (undefined = no time rules). */
  now?: Date
  selectedGroup?: string
}

/**
 * Resolve a model's headline input/output prices on the SAME basis the model
 * card and pricing table use: dynamic (tiered) billing when configured,
 * falling back to static ratios. Labels are localized here so callers can
 * render the rows directly.
 */
export function getModelPriceDisplay(
  model: PricingModel,
  options: ModelPriceDisplayOptions,
  t: (key: string, options?: { price: string }) => string,
  language: string
): ModelPriceDisplay {
  const tokenUnitLabel = options.tokenUnit === 'K' ? '1K' : '1M'
  const showRechargePrice = options.showRechargePrice ?? false
  const priceRate = options.priceRate ?? 1
  const usdExchangeRate = options.usdExchangeRate ?? 1

  const displayOptions = {
    tokenUnit: options.tokenUnit,
    showRechargePrice,
    priceRate,
    usdExchangeRate,
    now: options.now,
    groupRatioMultiplier: getDynamicDisplayGroupRatio(
      model,
      options.selectedGroup
    ),
  }
  if (model.video_pricing) {
    const video = videoCatalogPrice(model.video_pricing, displayOptions)
    if (video) {
      // Compact featured/compare surfaces have no room for the tier details.
      const unqualifiedOffer = video.referenceTier ? undefined : video.offer
      return {
        free: video.free,
        unavailable: false,
        request: {
          formatted: video.referenceTier
            ? t('From {{price}}', { price: video.formatted })
            : video.formatted,
          unit: t('request'),
          offer: unqualifiedOffer,
        },
      }
    }
  }

  const dynamicSummary = getDynamicPricingSummary(model, displayOptions)
  const listRates = model.model_list_prices
    ? getComparableModelListRates(model, dynamicSummary)
    : {}

  if (dynamicSummary) {
    if (dynamicSummary.isSpecialExpression) {
      return { free: false, unavailable: true }
    }
    const entries = dynamicSummary.primaryEntries
    if (entries.length === 0) {
      return { free: false, unavailable: true }
    }

    const inputEntry = entries.find((entry) => entry.field === 'inputPrice')
    const outputEntry = entries.find((entry) => entry.field === 'outputPrice')
    const requestEntry = entries.find(
      (entry) =>
        entry.unit === 'request' &&
        (entry.field === 'fixedPrice' || entry.field === 'modelPrice')
    )
    const imageEntry = entries.find(
      (entry) => entry.unit === 'image' && entry.field === 'fixedPrice'
    )
    if (inputEntry || outputEntry || requestEntry || imageEntry) {
      return {
        ...(dynamicSummary.isTimePricing ? { currentPeriod: true } : {}),
        free: false,
        unavailable: false,
        input: inputEntry
          ? {
              formatted: inputEntry.formattedRange ?? inputEntry.formatted,
              unit: tokenUnitLabel,
              offer: dynamicModelListPriceComparison(
                model,
                listRates,
                inputEntry,
                displayOptions
              ),
            }
          : undefined,
        output: outputEntry
          ? {
              formatted: outputEntry.formattedRange ?? outputEntry.formatted,
              unit: tokenUnitLabel,
              offer: dynamicModelListPriceComparison(
                model,
                listRates,
                outputEntry,
                displayOptions
              ),
            }
          : undefined,
        request: requestEntry
          ? {
              formatted: requestEntry.formattedRange ?? requestEntry.formatted,
              unit: t('request'),
              offer: dynamicModelListPriceComparison(
                model,
                listRates,
                requestEntry,
                displayOptions
              ),
            }
          : undefined,
        image: imageEntry
          ? {
              formatted: imageEntry.formattedRange ?? imageEntry.formatted,
              unit: t('image'),
              offer: dynamicModelListPriceComparison(
                model,
                listRates,
                imageEntry,
                displayOptions
              ),
            }
          : undefined,
      }
    }

    // Usage-metered fields collapse to the first labeled card row.
    const first = entries[0]
    const unitLabelKey = getDynamicPriceUnitLabelKey(first)
    const unit = taskUsageUnitLabel(
      first,
      language,
      unitLabelKey ? t(unitLabelKey) : tokenUnitLabel
    )
    const label =
      first.labelKind === 'i18n'
        ? t(first.shortLabel)
        : taskPriceLabel(first.description, first.shortLabel, language)
    return {
      free: false,
      unavailable: false,
      primary: {
        label,
        formatted: first.formattedRange ?? first.formatted,
        taskField: first.field,
        freeUnits: first.freeUnits,
        variableFreeUnits: first.variableFreeUnits,
        unit,
        offer: dynamicModelListPriceComparison(
          model,
          listRates,
          first,
          displayOptions
        ),
      },
    }
  }

  if (
    isUnconfiguredTaskUsageModel(model) ||
    model.billing_mode === 'tiered_expr'
  ) {
    return { free: false, unavailable: true }
  }

  // Static pricing basis.
  if (model.quota_type === QUOTA_TYPE_VALUES.REQUEST) {
    const offer = modelListPriceComparison(
      model,
      listRates,
      'request',
      displayOptions
    )
    if ((model.model_price ?? 0) <= 0 && offer?.savings === undefined) {
      return { free: true, unavailable: false }
    }
    return {
      free: false,
      unavailable: false,
      request: {
        formatted: formatRequestPrice(
          model,
          showRechargePrice,
          priceRate,
          usdExchangeRate,
          options.selectedGroup
        ),
        unit: t('request'),
        offer,
      },
    }
  }

  const inputOffer = modelListPriceComparison(
    model,
    listRates,
    'input',
    displayOptions
  )
  const outputOffer = modelListPriceComparison(
    model,
    listRates,
    'output',
    displayOptions
  )
  if (
    model.model_ratio <= 0 &&
    inputOffer?.savings === undefined &&
    outputOffer?.savings === undefined
  ) {
    return { free: true, unavailable: false }
  }

  return {
    free: false,
    unavailable: false,
    input: {
      formatted: formatPrice(
        model,
        'input',
        options.tokenUnit,
        showRechargePrice,
        priceRate,
        usdExchangeRate,
        options.selectedGroup
      ),
      unit: tokenUnitLabel,
      offer: inputOffer,
    },
    output: {
      formatted: formatPrice(
        model,
        'output',
        options.tokenUnit,
        showRechargePrice,
        priceRate,
        usdExchangeRate,
        options.selectedGroup
      ),
      unit: tokenUnitLabel,
      offer: outputOffer,
    },
  }
}
