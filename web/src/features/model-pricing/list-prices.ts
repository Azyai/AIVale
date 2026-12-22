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
import { TOKEN_VARIABLES } from '@/features/pricing/lib/billing-expression/types'
import { toIntlLocale } from '@/i18n/languages'

export const MODEL_LIST_PRICE_UNITS = [
  'input',
  'output',
  'request',
  'image',
] as const

export type ModelListPriceUnit = (typeof MODEL_LIST_PRICE_UNITS)[number]
export const TOKEN_LIST_PRICE_FIELDS = TOKEN_VARIABLES.filter(
  (field) => field !== 'len'
)
export type TokenListPriceField = (typeof TOKEN_LIST_PRICE_FIELDS)[number]
export type TokenListPriceTier = {
  selector: string
  prices: Record<string, number>
}
export type TaskListPriceTier = {
  plugin?: string
  conditions: Record<string, string>
  prices: Record<string, number>
}

export type ModelListPrices = Partial<Record<ModelListPriceUnit, number>> & {
  task_tiers?: TaskListPriceTier[]
  token_tiers?: TokenListPriceTier[]
}

export function isTokenListPriceField(
  field: string
): field is TokenListPriceField {
  return TOKEN_LIST_PRICE_FIELDS.some((candidate) => candidate === field)
}

export function findTokenListPriceTier(
  tiers: TokenListPriceTier[] | undefined,
  selector: string
) {
  return tiers?.find((row) => row.selector === selector)
}

export function getTokenTierOriginalPrice(
  prices: ModelListPrices | undefined,
  selector: string | undefined,
  key: string
): number | undefined {
  if (!isTokenListPriceField(key)) return undefined
  if (selector !== undefined) {
    const rate = findTokenListPriceTier(prices?.token_tiers, selector)?.prices[
      key
    ]
    if (rate !== undefined) return rate
  }
  if (key === 'p') return prices?.input
  if (key === 'c') return prices?.output
  return undefined
}

export function setTokenListPrice(
  tiers: TokenListPriceTier[] | undefined,
  selector: string,
  field: string,
  value: number | undefined
): TokenListPriceTier[] {
  const rows = tiers ?? []
  if (!isTokenListPriceField(field)) return rows
  return setTierPrice(
    rows,
    findTokenListPriceTier(rows, selector),
    { selector },
    field,
    value
  )
}

function taskTierKey(
  conditions: Record<string, string>,
  plugin?: string
): string {
  return JSON.stringify([
    plugin ?? '',
    Object.keys(conditions)
      .sort()
      .map((key) => [key, conditions[key]]),
  ])
}

export function findTaskListPriceTier(
  tiers: TaskListPriceTier[] | undefined,
  conditions: Record<string, string>,
  plugin?: string
) {
  return tiers?.find(
    (row) =>
      row.plugin === plugin &&
      Object.keys(row.conditions).length === Object.keys(conditions).length &&
      Object.entries(row.conditions).every(
        ([key, value]) =>
          Object.hasOwn(conditions, key) && conditions[key] === value
      )
  )
}

export function setTaskListPrice(
  tiers: TaskListPriceTier[] | undefined,
  conditions: Record<string, string>,
  field: string,
  value: number | undefined,
  plugin?: string
): TaskListPriceTier[] {
  const current = findTaskListPriceTier(tiers, conditions, plugin)
  return setTierPrice(
    tiers ?? [],
    current,
    { ...(plugin ? { plugin } : {}), conditions },
    field,
    value
  )
}

function setTierPrice<T extends { prices: Record<string, number> }>(
  rows: T[],
  current: T | undefined,
  identity: Omit<T, 'prices'>,
  field: string,
  value: number | undefined
): T[] {
  if (current?.prices[field] === value) return rows
  const prices =
    value === undefined
      ? { ...current?.prices }
      : { ...current?.prices, [field]: value }
  if (value === undefined) {
    delete prices[field]
    if (!Object.keys(prices).length) {
      return rows.filter((row) => row !== current)
    }
  }
  const updated = { ...identity, prices } as T
  return current
    ? rows.map((row) => (row === current ? updated : row))
    : [...rows, updated]
}

function validPrice(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validTaskTiers(value: unknown): value is TaskListPriceTier[] {
  if (!Array.isArray(value)) return false
  const seen = new Set<string>()
  return value.every((row: unknown) => {
    if (!isRecord(row) || !isRecord(row.conditions) || !isRecord(row.prices)) {
      return false
    }
    if (
      Object.keys(row).some(
        (key) => !['plugin', 'prices', 'conditions'].includes(key)
      )
    ) {
      return false
    }
    if (
      row.plugin !== undefined &&
      (typeof row.plugin !== 'string' ||
        !/^[a-z0-9][a-z0-9_-]{0,29}$/.test(row.plugin))
    ) {
      return false
    }
    for (const [field, option] of Object.entries(row.conditions)) {
      if (
        !field ||
        field.trim() !== field ||
        typeof option !== 'string' ||
        !option.trim()
      ) {
        return false
      }
    }
    const fields = Object.entries(row.prices)
    if (
      !fields.length ||
      fields.some(
        ([field, rate]) => !field || field.trim() !== field || !validPrice(rate)
      )
    ) {
      return false
    }
    const key = taskTierKey(
      row.conditions as Record<string, string>,
      row.plugin
    )
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function validTokenTiers(value: unknown): value is TokenListPriceTier[] {
  if (!Array.isArray(value)) return false
  const selectors = new Set<string>()
  return value.every((row: unknown) => {
    if (
      !isRecord(row) ||
      Object.keys(row).length !== 2 ||
      typeof row.selector !== 'string' ||
      !row.selector ||
      row.selector.trim() !== row.selector ||
      selectors.has(row.selector) ||
      !isRecord(row.prices)
    ) {
      return false
    }
    selectors.add(row.selector)
    const prices = Object.entries(row.prices)
    return (
      prices.length > 0 &&
      prices.every(
        ([field, price]) => isTokenListPriceField(field) && validPrice(price)
      )
    )
  })
}

export function isModelListPrices(value: unknown): value is ModelListPrices {
  return (
    isRecord(value) &&
    Object.entries(value).every(([unit, price]) => {
      if (unit === 'task_tiers') return validTaskTiers(price)
      if (unit === 'token_tiers') return validTokenTiers(price)
      return (
        MODEL_LIST_PRICE_UNITS.some((candidate) => candidate === unit) &&
        validPrice(price)
      )
    })
  )
}

export function modelListPricesEqual(
  first?: ModelListPrices,
  second?: ModelListPrices
): boolean {
  if (
    !MODEL_LIST_PRICE_UNITS.every((unit) => first?.[unit] === second?.[unit])
  ) {
    return false
  }
  return (
    tierPricesEqual(first?.task_tiers ?? [], second?.task_tiers ?? [], (row) =>
      taskTierKey(row.conditions, row.plugin)
    ) &&
    tierPricesEqual(
      first?.token_tiers ?? [],
      second?.token_tiers ?? [],
      (row) => row.selector
    )
  )
}

function tierPricesEqual<T extends { prices: Record<string, number> }>(
  left: T[],
  right: T[],
  key: (row: T) => string
): boolean {
  if (left.length !== right.length) return false
  const byKey = new Map(right.map((row) => [key(row), row.prices]))
  return left.every((row) => {
    const prices = byKey.get(key(row))
    return (
      prices !== undefined &&
      Object.keys(row.prices).length === Object.keys(prices).length &&
      Object.entries(row.prices).every(
        ([field, value]) => prices[field] === value
      )
    )
  })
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
