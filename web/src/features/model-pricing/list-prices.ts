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
import { toIntlLocale } from '@/i18n/languages'

export const MODEL_LIST_PRICE_UNITS = [
  'input',
  'output',
  'request',
  'image',
] as const

export type ModelListPriceUnit = (typeof MODEL_LIST_PRICE_UNITS)[number]
export type ModelListPrices = Partial<Record<ModelListPriceUnit, number>>

export function isModelListPrices(value: unknown): value is ModelListPrices {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.entries(value).every(
      ([unit, price]) =>
        MODEL_LIST_PRICE_UNITS.some((candidate) => candidate === unit) &&
        typeof price === 'number' &&
        Number.isFinite(price) &&
        price >= 0
    )
  )
}

export function modelListPricesEqual(
  first?: ModelListPrices,
  second?: ModelListPrices
): boolean {
  return MODEL_LIST_PRICE_UNITS.every(
    (unit) => first?.[unit] === second?.[unit]
  )
}

export function priceSavings(
  original: number | undefined,
  current: number | undefined
): number | undefined {
  if (
    original === undefined ||
    current === undefined ||
    !Number.isFinite(original) ||
    !Number.isFinite(current) ||
    current < 0 ||
    original <= current
  ) {
    return undefined
  }
  return (original - current) / original
}

export function formatPriceSavings(savings: number, language: string): string {
  return new Intl.NumberFormat(toIntlLocale(language), {
    style: 'percent',
    maximumFractionDigits: 2,
  }).format(savings)
}
