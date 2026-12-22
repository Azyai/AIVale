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
import { useId, useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Field, FieldLabel } from '@/components/ui/field'
import { InputGroup, InputGroupAddon } from '@/components/ui/input-group'
import {
  formatPricingAmount,
  type PricingCurrency,
} from '@/features/model-pricing/currency'
import {
  findTokenListPriceTier,
  formatPriceSavings,
  priceSavings,
  setTokenListPrice,
  type ModelListPriceUnit,
  type ModelListPrices,
} from '@/features/model-pricing/list-prices'
import { PricingAmountInput } from '@/features/model-pricing/pricing-amount-input'
import {
  BILLING_PRICING_VARS,
  billingTierLabel,
  getTokenListPriceTiers,
} from '@/features/pricing/lib/billing-expr'
import { formatBillingCondition } from '@/features/pricing/lib/billing-expression/condition-display'

const unitLabels: Record<ModelListPriceUnit, string> = {
  input: 'Input',
  output: 'Output',
  request: 'Per-request',
  image: 'Per image',
}

export function OriginalPriceSection(props: {
  children: ReactNode
  title?: string
}) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <section aria-labelledby={id} className='space-y-3 border-t pt-4'>
      <div className='space-y-1'>
        <h3 id={id} className='text-sm font-medium'>
          {props.title ?? t('Original prices')}
        </h3>
        <p className='text-muted-foreground text-xs'>
          {t(
            'A higher original price appears alongside the current price in the Model Square.'
          )}
        </p>
      </div>
      {props.children}
    </section>
  )
}

export function OriginalPriceField(props: {
  label: string
  suffix: string
  currency: PricingCurrency
  original?: number
  current?: number
  note?: ReactNode
  onChange: (original: number | undefined) => void
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const savings = priceSavings(props.original, props.current)
  const invalid =
    props.original !== undefined &&
    props.current !== undefined &&
    Number.isFinite(props.current) &&
    props.original < props.current
  const errorId = `${id}-error`
  return (
    <Field className='min-w-0 gap-1.5'>
      <FieldLabel htmlFor={id}>{props.label}</FieldLabel>
      <InputGroup>
        <InputGroupAddon>{props.currency.symbol}</InputGroupAddon>
        <PricingAmountInput
          id={id}
          value={String(props.original ?? '')}
          onChange={(usd) =>
            props.onChange(usd === '' ? undefined : Number(usd))
          }
          currency={props.currency}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          data-billing-invalid={invalid || undefined}
          grouped
        />
        <InputGroupAddon align='inline-end'>/ {props.suffix}</InputGroupAddon>
      </InputGroup>
      {props.note}
      {invalid && (
        <p id={errorId} role='alert' className='text-destructive text-xs'>
          {t('The list price must be at least the current price.')}
        </p>
      )}
      {props.current !== undefined && Number.isFinite(props.current) && (
        <p className='text-muted-foreground flex flex-wrap gap-x-2 text-xs tabular-nums'>
          <span>
            {t('Current Price')}{' '}
            {formatPricingAmount(props.current, props.currency)}
          </span>
          {savings !== undefined && (
            <span className='text-success font-medium'>
              {t('{{percent}} off', {
                percent: formatPriceSavings(savings, i18n.language),
              })}
            </span>
          )}
        </p>
      )}
    </Field>
  )
}

export function ModelListPriceEditor(props: {
  value: ModelListPrices
  onChange: (value: ModelListPrices) => void
  currency: PricingCurrency
  units: readonly ModelListPriceUnit[]
  currentPrices?: ModelListPrices
}) {
  const { t } = useTranslation()
  if (props.units.length === 0) return null
  return (
    <OriginalPriceSection>
      <div className='grid gap-3 sm:grid-cols-2'>
        {props.units.map((unit) => (
          <OriginalPriceField
            key={unit}
            label={t(unitLabels[unit])}
            suffix={
              unit === 'input' || unit === 'output'
                ? t('{{unit}} tokens', { unit: '1M' })
                : t(unit)
            }
            original={props.value[unit]}
            current={props.currentPrices?.[unit]}
            currency={props.currency}
            onChange={(original) => {
              const next = { ...props.value }
              if (original === undefined) delete next[unit]
              else next[unit] = original
              props.onChange(next)
            }}
          />
        ))}
      </div>
    </OriginalPriceSection>
  )
}

export function TokenTierListPriceEditor(props: {
  expression: string
  value: ModelListPrices
  onChange: (value: ModelListPrices) => void
  currency: PricingCurrency
  modelUnits: readonly ModelListPriceUnit[]
}) {
  const { t, i18n } = useTranslation()
  const tiers = useMemo(
    () => getTokenListPriceTiers(props.expression),
    [props.expression]
  )
  const groups = tiers.flatMap((tier) => {
    const selector = tier.listPriceSelector
    if (!selector || tier.billingUnit === 'request') return []
    const originals = findTokenListPriceTier(
      props.value.token_tiers,
      selector
    )?.prices
    const fields = BILLING_PRICING_VARS.flatMap((variable) => {
      if (!variable.field) return []
      const current = tier[variable.field]
      if (typeof current !== 'number' || !Number.isFinite(current)) return []
      // A single token tier already exposes comparable input and output prices at model level.
      if (
        tiers.length === 1 &&
        originals?.[variable.key] === undefined &&
        ((variable.key === 'p' && props.modelUnits.includes('input')) ||
          (variable.key === 'c' && props.modelUnits.includes('output')))
      ) {
        return []
      }
      return [{ variable, current }]
    })
    return fields.length ? [{ tier, selector, originals, fields }] : []
  })
  if (!groups.length) return null
  return (
    <OriginalPriceSection title={t('Original prices by tier')}>
      {groups.map(({ tier, selector, originals, fields }) => {
        const condition =
          tier.conditionText ||
          tier.conditions
            .map((part) => `${part.var} ${part.op} ${part.value}`)
            .join(' && ')
        let description =
          condition &&
          (formatBillingCondition(condition, t, i18n.language) ?? t(condition))
        if (!description && tiers.length > 1) {
          description = t('No preceding rule matched')
        }
        return (
          <fieldset key={selector} className='min-w-0 space-y-2'>
            <legend className='text-sm font-medium break-words'>
              {billingTierLabel(tier.label, t)}
            </legend>
            {description && (
              <p className='text-muted-foreground text-xs break-words'>
                {description}
              </p>
            )}
            <div className='grid gap-3 sm:grid-cols-2'>
              {fields.map(({ variable, current }) => {
                const label =
                  variable.key === 'cc' &&
                  typeof tier.cacheCreate1hPrice === 'number'
                    ? t('Cache Creation (5m)')
                    : t(variable.label)
                return (
                  <OriginalPriceField
                    key={variable.key}
                    label={`${label} · ${t('Original price')}`}
                    suffix={t('1M token')}
                    original={originals?.[variable.key]}
                    current={current}
                    currency={props.currency}
                    onChange={(value) => {
                      const next = { ...props.value }
                      const rows = setTokenListPrice(
                        next.token_tiers,
                        selector,
                        variable.key,
                        value
                      )
                      if (rows.length) next.token_tiers = rows
                      else delete next.token_tiers
                      props.onChange(next)
                    }}
                  />
                )
              })}
            </div>
          </fieldset>
        )
      })}
    </OriginalPriceSection>
  )
}
