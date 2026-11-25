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
import { Plus, Trash2 } from 'lucide-react'
import { useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon } from '@/components/ui/input-group'
import type { PricingCurrency } from '@/features/model-pricing/currency'
import {
  formatPriceSavings,
  priceSavings,
} from '@/features/model-pricing/list-prices'
import { PricingAmountInput } from '@/features/model-pricing/pricing-amount-input'
import {
  validateVideoPricing,
  type VideoPricingDraft,
} from '@/features/model-pricing/video-pricing'

const resolutionOptions = [
  '360p',
  '480p',
  '540p',
  '720p',
  '760p',
  '768p',
  '1080p',
  '2k',
  '4k',
]

export function VideoPricingEditor(props: {
  value: VideoPricingDraft
  onChange: (value: VideoPricingDraft) => void
  currency: PricingCurrency
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const nextId = useRef(
    Math.max(-1, ...props.value.tiers.map((tier) => tier.id)) + 1
  )
  const { value, onChange, currency } = props
  const validation = validateVideoPricing(value)
  const row = validation.issue ? validation.row : undefined
  const messages = {
    bounds: t(
      'Enter whole seconds from 1 to 3600. The maximum must be at least the minimum.'
    ),
    empty: t('Add at least one resolution and duration price.'),
    resolution: t('Enter a resolution such as 480p, 760p, 1080p, or 4K.'),
    'tier-bounds': t(
      'Keep this duration tier within the model limits and put the shorter duration first.'
    ),
    price: t('Enter a valid current price per request.'),
    'original-price': t('The list price must be at least the current price.'),
    overlap: t('Duration tiers for the same resolution cannot overlap.'),
  }
  const updateTier = (
    index: number,
    changes: Partial<VideoPricingDraft['tiers'][number]>
  ) =>
    onChange({
      ...value,
      tiers: value.tiers.map((tier, i) =>
        i === index ? { ...tier, ...changes } : tier
      ),
    })

  return (
    <section
      aria-labelledby={`${id}-heading`}
      data-billing-invalid={validation.issue ? 'true' : undefined}
      className='@container/video-pricing min-w-0 space-y-5'
    >
      <div className='space-y-3 rounded-lg border p-3 sm:p-4'>
        <div>
          <h4 id={`${id}-heading`} className='text-sm font-semibold'>
            {t('Video duration limits')}
          </h4>
          <p className='text-muted-foreground mt-1 text-xs'>
            {t('Requests outside this range are rejected before generation.')}
          </p>
        </div>
        <div className='grid grid-cols-2 gap-3'>
          <Field>
            <FieldLabel htmlFor={`${id}-min`}>
              {t('Minimum seconds')}
            </FieldLabel>
            <Input
              id={`${id}-min`}
              type='number'
              min={1}
              max={3600}
              step={1}
              inputMode='numeric'
              value={value.minSeconds}
              onChange={(event) =>
                onChange({ ...value, minSeconds: event.target.value })
              }
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-max`}>
              {t('Maximum seconds')}
            </FieldLabel>
            <Input
              id={`${id}-max`}
              type='number'
              min={1}
              max={3600}
              step={1}
              inputMode='numeric'
              value={value.maxSeconds}
              onChange={(event) =>
                onChange({ ...value, maxSeconds: event.target.value })
              }
            />
          </Field>
        </div>
      </div>
      <div className='space-y-2.5'>
        <div className='flex flex-wrap items-start justify-between gap-2'>
          <div className='min-w-0'>
            <h4 className='text-sm font-semibold'>
              {t('Resolution and duration prices')}
            </h4>
            <FieldDescription className='mt-1 text-xs'>
              {t(
                'Prices are per request. Enter the same start and end second for a fixed duration.'
              )}
            </FieldDescription>
          </div>
          <Button
            type='button'
            size='sm'
            variant='outline'
            onClick={() =>
              onChange({
                ...value,
                tiers: [
                  ...value.tiers,
                  {
                    id: nextId.current++,
                    resolution: '',
                    minSeconds: value.minSeconds,
                    maxSeconds: value.maxSeconds,
                    price: '',
                    originalPrice: '',
                  },
                ],
              })
            }
          >
            <Plus aria-hidden className='size-4' />
            {t('Add price tier')}
          </Button>
        </div>
        <datalist id={`${id}-resolutions`}>
          {resolutionOptions.map((resolution) => (
            <option key={resolution} value={resolution} />
          ))}
        </datalist>
        <div className='divide-y rounded-lg border empty:hidden'>
          {value.tiers.map((tier, index) => {
            const prefix = `${id}-${tier.id}`
            const invalid = row === index + 1
            const savings = priceSavings(
              tier.originalPrice === ''
                ? undefined
                : Number(tier.originalPrice),
              tier.price === '' ? undefined : Number(tier.price)
            )
            return (
              <fieldset
                key={tier.id}
                aria-label={t('Video price tier {{number}}', {
                  number: index + 1,
                })}
                className='min-w-0 space-y-3 px-3 py-3 sm:px-4'
              >
                <div className='flex items-end gap-3'>
                  <Field className='min-w-0 flex-1'>
                    <FieldLabel htmlFor={`${prefix}-resolution`}>
                      {t('Resolution')}
                    </FieldLabel>
                    <Input
                      id={`${prefix}-resolution`}
                      list={`${id}-resolutions`}
                      placeholder='1080p'
                      aria-invalid={
                        (invalid && validation.issue === 'resolution') ||
                        undefined
                      }
                      value={tier.resolution}
                      onChange={(event) =>
                        updateTier(index, { resolution: event.target.value })
                      }
                    />
                  </Field>
                  <Button
                    type='button'
                    variant='ghost'
                    size='icon'
                    title={t('Remove price tier')}
                    aria-label={t('Remove video price tier {{number}}', {
                      number: index + 1,
                    })}
                    onClick={() =>
                      onChange({
                        ...value,
                        tiers: value.tiers.filter((_, i) => i !== index),
                      })
                    }
                  >
                    <Trash2 aria-hidden className='size-4' />
                  </Button>
                </div>
                <div className='grid min-w-0 grid-cols-2 gap-3 @min-[640px]/video-pricing:grid-cols-4'>
                  <Field className='min-w-0'>
                    <FieldLabel htmlFor={`${prefix}-start`}>
                      {t('From (s)')}
                    </FieldLabel>
                    <Input
                      id={`${prefix}-start`}
                      type='number'
                      min={1}
                      step={1}
                      inputMode='numeric'
                      value={tier.minSeconds}
                      onChange={(event) =>
                        updateTier(index, { minSeconds: event.target.value })
                      }
                    />
                  </Field>
                  <Field className='min-w-0'>
                    <FieldLabel htmlFor={`${prefix}-end`}>
                      {t('To (s)')}
                    </FieldLabel>
                    <Input
                      id={`${prefix}-end`}
                      type='number'
                      min={1}
                      step={1}
                      inputMode='numeric'
                      value={tier.maxSeconds}
                      onChange={(event) =>
                        updateTier(index, { maxSeconds: event.target.value })
                      }
                    />
                  </Field>
                  <Field className='min-w-0'>
                    <FieldLabel htmlFor={`${prefix}-price`}>
                      {t('Current Price')}
                    </FieldLabel>
                    <InputGroup>
                      <InputGroupAddon>{currency.symbol}</InputGroupAddon>
                      <PricingAmountInput
                        grouped
                        id={`${prefix}-price`}
                        currency={currency}
                        value={tier.price}
                        onChange={(price) => updateTier(index, { price })}
                      />
                    </InputGroup>
                  </Field>
                  <Field className='min-w-0'>
                    <FieldLabel htmlFor={`${prefix}-original`}>
                      {t('List price (optional)')}
                    </FieldLabel>
                    <InputGroup>
                      <InputGroupAddon>{currency.symbol}</InputGroupAddon>
                      <PricingAmountInput
                        grouped
                        id={`${prefix}-original`}
                        currency={currency}
                        value={tier.originalPrice}
                        onChange={(originalPrice) =>
                          updateTier(index, { originalPrice })
                        }
                      />
                    </InputGroup>
                  </Field>
                </div>
                {savings !== undefined && (
                  <p className='text-success text-xs font-medium tabular-nums'>
                    {t('{{percent}} off', {
                      percent: formatPriceSavings(savings, i18n.language),
                    })}
                  </p>
                )}
                {invalid && validation.issue && (
                  <p className='text-destructive text-xs' role='status'>
                    {messages[validation.issue]}
                  </p>
                )}
              </fieldset>
            )
          })}
        </div>
        {validation.issue && row === undefined && (
          <p
            className={
              validation.issue === 'empty'
                ? 'text-muted-foreground text-xs'
                : 'text-destructive text-xs'
            }
            role='status'
          >
            {messages[validation.issue]}
          </p>
        )}
      </div>
    </section>
  )
}
