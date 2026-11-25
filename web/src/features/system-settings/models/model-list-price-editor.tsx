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
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import { Field, FieldLabel } from '@/components/ui/field'
import { InputGroup, InputGroupAddon } from '@/components/ui/input-group'
import {
  formatPricingAmount,
  type PricingCurrency,
} from '@/features/model-pricing/currency'
import {
  formatPriceSavings,
  priceSavings,
  type ModelListPriceUnit,
  type ModelListPrices,
} from '@/features/model-pricing/list-prices'
import { PricingAmountInput } from '@/features/model-pricing/pricing-amount-input'

const unitLabels: Record<ModelListPriceUnit, string> = {
  input: 'Input',
  output: 'Output',
  request: 'Per-request',
  image: 'Per image',
}

export function ModelListPriceEditor(props: {
  value: ModelListPrices
  onChange: (value: ModelListPrices) => void
  currency: PricingCurrency
  units: readonly ModelListPriceUnit[]
  currentPrices?: ModelListPrices
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  if (props.units.length === 0) return null

  return (
    <section aria-labelledby={id} className='space-y-3 border-t pt-4'>
      <div className='space-y-1'>
        <h3 id={id} className='text-sm font-medium'>
          {t('Original prices')}
        </h3>
        <p className='text-muted-foreground text-xs'>
          {t(
            'A higher original price appears alongside the current price in the Model Square.'
          )}
        </p>
      </div>
      <div className='grid gap-3 sm:grid-cols-2'>
        {props.units.map((unit) => {
          const original = props.value[unit]
          const current = props.currentPrices?.[unit]
          const savings = priceSavings(original, current)
          const invalid =
            original !== undefined &&
            current !== undefined &&
            Number.isFinite(current) &&
            original < current
          const errorId = `${id}-${unit}-error`
          const suffix =
            unit === 'input' || unit === 'output'
              ? t('{{unit}} tokens', { unit: '1M' })
              : t(unit)
          return (
            <Field key={unit} className='min-w-0 gap-1.5'>
              <FieldLabel htmlFor={`${id}-${unit}`}>
                {t(unitLabels[unit])}
              </FieldLabel>
              <InputGroup>
                <InputGroupAddon>{props.currency.symbol}</InputGroupAddon>
                <PricingAmountInput
                  id={`${id}-${unit}`}
                  value={original ?? ''}
                  onChange={(usd) => {
                    const next = { ...props.value }
                    if (usd === '') delete next[unit]
                    else next[unit] = Number(usd)
                    props.onChange(next)
                  }}
                  currency={props.currency}
                  aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? errorId : undefined}
                  data-billing-invalid={invalid || undefined}
                  grouped
                />
                <InputGroupAddon align='inline-end'>/ {suffix}</InputGroupAddon>
              </InputGroup>
              {invalid && (
                <p
                  id={errorId}
                  role='alert'
                  className='text-destructive text-xs'
                >
                  {t('The list price must be at least the current price.')}
                </p>
              )}
              {current !== undefined && Number.isFinite(current) && (
                <p className='text-muted-foreground flex flex-wrap gap-x-2 text-xs tabular-nums'>
                  <span>
                    {t('Current Price')}{' '}
                    {formatPricingAmount(current, props.currency)}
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
        })}
      </div>
    </section>
  )
}
