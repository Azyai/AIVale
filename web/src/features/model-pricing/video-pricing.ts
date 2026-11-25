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
export type VideoPricingTier = {
  resolution: string
  min_seconds: number
  max_seconds: number
  price: number
  original_price?: number
}

export type VideoPricingConfig = {
  min_seconds: number
  max_seconds: number
  tiers: VideoPricingTier[]
}

export type VideoPricingDraft = {
  minSeconds: string
  maxSeconds: string
  tiers: {
    id: number
    resolution: string
    minSeconds: string
    maxSeconds: string
    price: string
    originalPrice: string
  }[]
}

export function videoPricingDraft(
  config?: VideoPricingConfig
): VideoPricingDraft {
  return {
    minSeconds: String(config?.min_seconds ?? ''),
    maxSeconds: String(config?.max_seconds ?? ''),
    tiers: (config?.tiers ?? []).map((tier, id) => ({
      id,
      resolution: tier.resolution,
      minSeconds: String(tier.min_seconds),
      maxSeconds: String(tier.max_seconds),
      price: String(tier.price),
      originalPrice: String(tier.original_price ?? ''),
    })),
  }
}

type VideoPricingIssue =
  | 'bounds'
  | 'empty'
  | 'resolution'
  | 'tier-bounds'
  | 'price'
  | 'original-price'
  | 'overlap'

type VideoPricingResult =
  | { config: VideoPricingConfig; issue?: undefined }
  | { config?: undefined; issue: VideoPricingIssue; row?: number }

function seconds(value: string) {
  const number = Number(value)
  return /^\d+$/.test(value) &&
    Number.isInteger(number) &&
    number > 0 &&
    number <= 3600
    ? number
    : 0
}

export function normalizeVideoResolution(value: string): string {
  const resolution = value.trim().toLowerCase()
  if (resolution === '2k' || resolution === '4k' || resolution === '8k') {
    return resolution
  }
  const dimensions = /^(\d+)\s*[x×*]\s*(\d+)$/.exec(resolution)
  const match = /^(\d+)p?$/.exec(resolution)
  const height = dimensions
    ? Math.min(Number(dimensions[1]), Number(dimensions[2]))
    : Number(match?.[1])
  if (!Number.isSafeInteger(height) || height <= 0) return ''
  if (height === 2160) return '4k'
  return height === 4320 ? '8k' : `${height}p`
}

export function isVideoPricingConfig(
  value: unknown
): value is VideoPricingConfig {
  if (!value || typeof value !== 'object') return false
  const config = value as Partial<VideoPricingConfig>
  return (
    typeof config.min_seconds === 'number' &&
    typeof config.max_seconds === 'number' &&
    Array.isArray(config.tiers) &&
    config.tiers.every(
      (tier) =>
        tier &&
        typeof tier.resolution === 'string' &&
        typeof tier.min_seconds === 'number' &&
        typeof tier.max_seconds === 'number' &&
        typeof tier.price === 'number' &&
        (tier.original_price === undefined ||
          typeof tier.original_price === 'number')
    )
  )
}

export function validateVideoPricing(
  draft: VideoPricingDraft
): VideoPricingResult {
  const min = seconds(draft.minSeconds)
  const max = seconds(draft.maxSeconds)
  if (!min || max < min) return { issue: 'bounds' }
  if (!draft.tiers.length) return { issue: 'empty' }
  const tiers: VideoPricingTier[] = []
  for (const [index, input] of draft.tiers.entries()) {
    const row = index + 1
    const resolution = normalizeVideoResolution(input.resolution)
    if (!resolution) return { issue: 'resolution', row }
    const start = seconds(input.minSeconds)
    const end = seconds(input.maxSeconds)
    if (start < min || end < start || end > max) {
      return { issue: 'tier-bounds', row }
    }
    const price = Number(input.price)
    if (!input.price || !Number.isFinite(price) || price < 0) {
      return { issue: 'price', row }
    }
    const original = input.originalPrice
      ? Number(input.originalPrice)
      : undefined
    if (
      original !== undefined &&
      (!Number.isFinite(original) || original < price)
    ) {
      return { issue: 'original-price', row }
    }
    if (
      tiers.some(
        (tier) =>
          tier.resolution === resolution &&
          start <= tier.max_seconds &&
          end >= tier.min_seconds
      )
    ) {
      return { issue: 'overlap', row }
    }
    tiers.push({
      resolution,
      min_seconds: start,
      max_seconds: end,
      price,
      ...(original === undefined ? {} : { original_price: original }),
    })
  }
  return { config: { min_seconds: min, max_seconds: max, tiers } }
}
