import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { Combobox } from '@/components/ui/combobox'
import { Field, FieldLabel } from '@/components/ui/field'
import {
  formatPricingAmount,
  USD_PRICING_CURRENCY,
} from '@/features/model-pricing/currency'
import { PricingAmountInput } from '@/features/model-pricing/pricing-amount-input'
import { api } from '@/lib/api'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

type ToolPrice = {
  tool: string
  inherited_price: number
  model_price?: number
}

type ToolPricesResponse = {
  success: boolean
  message: string
  data: ToolPrice[]
}
const endpoint = '/api/option/model_tool_pricing'

export function ModelToolPricing(props: { modelName: string }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const priceId = useId()
  const [open, setOpen] = useState(false)
  const [tool, setTool] = useState('web_search')
  const [draft, setDraft] = useState<string | null>(null)
  const queryKey = ['model-tool-pricing', props.modelName]
  const prices = useQuery({
    queryKey,
    enabled: open,
    queryFn: async () => {
      const response = await api.get<ToolPricesResponse>(endpoint, {
        params: { model: props.modelName },
      })
      return requireServerSuccess(response.data).data
    },
    meta: { errorToast: false },
  })

  const update = useMutation({
    mutationFn: async (value: { tool: string; price: number | null }) => {
      const response = await api.patch<ToolPricesResponse>(endpoint, {
        model_name: props.modelName,
        prices: { [value.tool]: value.price },
      })
      return requireServerSuccess(response.data).data
    },
    onSuccess: (values) => {
      queryClient.setQueryData(queryKey, values)
      void queryClient.invalidateQueries({ queryKey: ['system-options'] })
      setDraft(null)
      toast.success(t('Setting updated successfully'))
    },
    onError: (error) => handleServerError(error, t('Failed to update setting')),
  })

  const options = (prices.data ?? []).map((variant) => {
    let label = variant.tool
    if (variant.tool === 'web_search') label = t('Web search')
    if (variant.tool === 'image_generation') label = t('Image Generation')
    if (variant.tool === 'file_search') label = t('File search')
    if (label !== variant.tool) label = `${label} (${variant.tool})`
    return { value: variant.tool, label }
  })
  const current = prices.data?.find((row) => row.tool === tool)
  const amount =
    draft ??
    (current?.model_price === undefined ? '' : String(current.model_price))
  const editable = prices.isSuccess && !prices.isFetching && !update.isPending

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className='space-y-3 border-t pt-3'
    >
      <CollapsibleTrigger
        render={<Button type='button' variant='outline' size='sm' />}
      >
        <ChevronDown aria-hidden='true' className='size-4' />
        {t('Tool prices')}
      </CollapsibleTrigger>
      <CollapsibleContent className='space-y-3'>
        <p className='text-muted-foreground max-w-prose text-xs'>
          {t(
            'Metered tool calls are charged separately from model usage. Enter USD per 1,000 calls for this model.'
          )}
        </p>
        {prices.isPending && (
          <p role='status' className='text-muted-foreground text-sm'>
            {t('Loading...')}
          </p>
        )}
        {prices.isError && (
          <div className='flex flex-wrap items-center gap-2'>
            <p role='alert' className='text-destructive text-sm'>
              {t('Failed to load model pricing')}
            </p>
            <Button
              type='button'
              size='sm'
              variant='outline'
              onClick={() => void prices.refetch()}
            >
              {t('Retry')}
            </Button>
          </div>
        )}
        {prices.isSuccess && (
          <>
            <div className='grid gap-3 sm:grid-cols-2'>
              <Field>
                <FieldLabel>{t('Tool')}</FieldLabel>
                <Combobox
                  aria-label={t('Tool')}
                  value={tool}
                  options={options}
                  disabled={!editable}
                  onValueChange={(value) => {
                    if (!value) return
                    setTool(value)
                    setDraft(null)
                  }}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={priceId}>
                  {t('Model tool price override')}
                </FieldLabel>
                <PricingAmountInput
                  id={priceId}
                  value={amount}
                  onChange={setDraft}
                  disabled={!editable || !current}
                />
                {current && (
                  <p className='text-muted-foreground text-xs'>
                    {t('Inherited price: {{price}}', {
                      price: formatPricingAmount(
                        current.inherited_price,
                        USD_PRICING_CURRENCY
                      ),
                    })}
                  </p>
                )}
              </Field>
            </div>
            <div className='flex flex-wrap gap-2'>
              <Button
                type='button'
                variant='outline'
                size='sm'
                disabled={
                  !editable || !current || draft === null || amount === ''
                }
                onClick={() => update.mutate({ tool, price: Number(amount) })}
              >
                {update.isPending ? t('Saving...') : t('Save tool price')}
              </Button>
              {current?.model_price !== undefined && (
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  disabled={!editable}
                  onClick={() => update.mutate({ tool, price: null })}
                >
                  {t('Use inherited price')}
                </Button>
              )}
            </div>
          </>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}
