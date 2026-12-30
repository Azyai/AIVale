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
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertTriangle, Save } from 'lucide-react'
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { sideDrawerContentClassName } from '@/components/drawer-layout'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import {
  previewModelPricing,
  previewModelPricingConversion,
  type ModelPricingPluginVariant,
} from '@/features/model-pricing/api'
import {
  formatPricingAmount,
  getSitePricingCurrency,
  isValidPricingCurrency,
  USD_PRICING_CURRENCY,
} from '@/features/model-pricing/currency'
import {
  modelListPricesEqual,
  MODEL_LIST_PRICE_UNITS,
  setTaskListPrice,
  type ModelListPrices,
} from '@/features/model-pricing/list-prices'
import {
  modelPricingDisplay,
  pricingFromDraft,
  pricingRow,
} from '@/features/model-pricing/pricing'
import {
  PricingConversionDialog,
  type PricingConversionPreview,
} from '@/features/model-pricing/pricing-conversion-dialog'
import { PricingCurrencySelector } from '@/features/model-pricing/pricing-currency-selector'
import {
  validateVideoPricing,
  videoPricingDraft,
  type VideoPricingDraft,
} from '@/features/model-pricing/video-pricing'
import { usePricingData } from '@/features/pricing/hooks/use-pricing-data'
import { combineBillingExpr } from '@/features/pricing/lib/billing-expr'
import { getDynamicPricingSummary } from '@/features/pricing/lib/dynamic-price'
import { getComparableModelListRates } from '@/features/pricing/lib/model-discount'
import { pluginExpressionsEqual } from '@/features/pricing/lib/plugin-pricing'
import {
  createDefaultTaskVisualConfig,
  generateTaskExprFromConfig,
} from '@/features/pricing/lib/task-expr'
import type { BillingUsageSchema } from '@/features/pricing/types'
import { useDebounce } from '@/hooks/use-debounce'
import { handleServerError } from '@/lib/handle-server-error'
import { cn } from '@/lib/utils'
import { usePricingPreferencesStore } from '@/stores/pricing-preferences-store'
import { useSystemConfigStore } from '@/stores/system-config-store'

import {
  ModelListPriceEditor,
  TokenTierListPriceEditor,
} from './model-list-price-editor'
import {
  buildPreviewRows,
  createInitialLaneState,
  createModelPricingSchema,
  hasValue,
  laneConfigs,
  toNumberOrNull,
  type ModelPricingFormValues,
  type ModelRatioData,
  type PreviewRow,
  type PricingMode,
} from './model-pricing-core'
import { ModelToolPricing } from './model-tool-pricing'
import { getModelPricingCategory } from './pricing-model-category'
import { TaskPluginPricingEditor } from './task-plugin-pricing-editor'
import { TaskUsagePricingEditor } from './task-usage-pricing-editor'
import { TieredPricingEditor } from './tiered-pricing-editor'
import { VideoPricingEditor } from './video-pricing-editor'

export type { ModelRatioData } from './model-pricing-core'

type ModelPricingSheetProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  editData?: ModelRatioData | null
  onSave?: () => void | Promise<void>
  isSaving?: boolean
  usageSchema?: BillingUsageSchema
  pluginVariants?: ModelPricingPluginVariant[]
  onDirtyChange?: (dirty: boolean) => void
}

type ModelPricingEditorPanelProps = Omit<
  ModelPricingSheetProps,
  'open' | 'onOpenChange'
> & {
  className?: string
  embedded?: boolean
  scrollHeader?: ReactNode
  preferVideoPricing?: boolean
  allowImagePricing?: boolean
}

export type ModelPricingEditorPanelHandle = {
  commitDraft: () => Promise<ModelRatioData | null>
}

const DEFAULT_TOKEN_BILLING_EXPR = 'tier("base", p * 0 + c * 0)'

export const ModelPricingSheet = forwardRef<
  ModelPricingEditorPanelHandle,
  ModelPricingSheetProps
>(function ModelPricingSheet(
  {
    open,
    onOpenChange,
    editData,
    onSave,
    isSaving,
    usageSchema,
    pluginVariants,
    onDirtyChange,
  },
  ref
) {
  const { t } = useTranslation()
  const title = editData ? t('Edit model pricing') : t('Add model pricing')
  const description = editData?.name || t('New model')

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side='right'
        className={sideDrawerContentClassName('bg-popover sm:max-w-2xl')}
      >
        <SheetHeader className='sr-only'>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <ModelPricingEditorPanel
          ref={ref}
          editData={editData}
          usageSchema={usageSchema}
          pluginVariants={pluginVariants}
          onDirtyChange={onDirtyChange}
          onSave={onSave}
          isSaving={isSaving}
          className='h-full rounded-none border-0'
        />
      </SheetContent>
    </Sheet>
  )
})

export const ModelPricingEditorPanel = forwardRef<
  ModelPricingEditorPanelHandle,
  ModelPricingEditorPanelProps
>(function ModelPricingEditorPanel(
  {
    editData,
    className,
    onSave,
    isSaving,
    usageSchema,
    pluginVariants,
    onDirtyChange,
    embedded = false,
    scrollHeader,
    preferVideoPricing = false,
    allowImagePricing = false,
  },
  ref
) {
  const { t } = useTranslation()
  const videoPriceSwitchId = useId()
  const formElementRef = useRef<HTMLFormElement>(null)
  const currencyConfig = useSystemConfigStore((state) => state.config.currency)
  const preference = usePricingPreferencesStore((state) => state.currency)
  const siteCurrency = useMemo(
    () => getSitePricingCurrency(currencyConfig),
    [currencyConfig]
  )
  const currency =
    preference === 'site' && isValidPricingCurrency(siteCurrency)
      ? siteCurrency
      : USD_PRICING_CURRENCY
  const [pricingMode, setPricingMode] = useState<PricingMode>('tiered_expr')
  const [listPrices, setListPrices] = useState<ModelListPrices>({})
  const updateTaskListPrice = useCallback(
    (
      conditions: Record<string, string>,
      field: string,
      value: number | undefined,
      plugin?: string
    ) => {
      setListPrices((current) => {
        const next = { ...current }
        const tiers = setTaskListPrice(
          current.task_tiers,
          conditions,
          field,
          value,
          plugin
        )
        if (tiers.length > 0) next.task_tiers = tiers
        else delete next.task_tiers
        return next
      })
    },
    []
  )
  const taskOriginalPrices = useMemo(
    () => ({
      tiers: listPrices.task_tiers,
      onChange: updateTaskListPrice,
    }),
    [listPrices.task_tiers, updateTaskListPrice]
  )
  const [videoDraft, setVideoDraft] = useState<VideoPricingDraft | null>(null)
  const {
    promptPrice,
    prices: lanePrices,
    enabled: laneEnabled,
  } = useMemo(() => createInitialLaneState(editData), [editData])
  const [billingExpr, setBillingExpr] = useState(DEFAULT_TOKEN_BILLING_EXPR)
  const [conversionReason, setConversionReason] = useState('')
  const [wasConverted, setWasConverted] = useState(false)
  const [manualConfirmOpen, setManualConfirmOpen] = useState(false)
  const [manualEntry, setManualEntry] = useState(false)
  const conversionGeneration = useRef(0)
  const [conversionPreview, setConversionPreview] =
    useState<PricingConversionPreview | null>(null)
  const conversion = useMutation({
    mutationFn: previewModelPricingConversion,
    meta: { errorToast: false },
  })
  const [requestRuleExpr, setRequestRuleExpr] = useState('')
  const [pluginExpressions, setPluginExpressions] = useState<
    Record<string, string>
  >({})
  const [editorReloadToken, setEditorReloadToken] = useState(0)
  const isEditMode = !!editData
  const hasLegacyPricing =
    editData &&
    [
      editData.price,
      editData.ratio,
      editData.completionRatio,
      editData.cacheRatio,
      editData.createCacheRatio,
      editData.imageRatio,
      editData.audioRatio,
      editData.audioCompletionRatio,
    ].some(hasValue)
  let initialPricingMode: PricingMode = 'tiered_expr'
  if (editData?.billingMode !== 'tiered_expr' && hasLegacyPricing) {
    initialPricingMode = hasValue(editData?.price) ? 'per-request' : 'per-token'
  }
  if (editData?.videoPricing || preferVideoPricing) {
    initialPricingMode = 'tiered_expr'
  }
  const initialBillingExpr =
    editData?.billingExpr ||
    (initialPricingMode === 'tiered_expr' ? DEFAULT_TOKEN_BILLING_EXPR : '')
  const { models: pricingModels } = usePricingData()

  const form = useForm<ModelPricingFormValues>({
    resolver: zodResolver(createModelPricingSchema(t)),
    defaultValues: {
      name: '',
      price: '',
      ratio: '',
      cacheRatio: '',
      createCacheRatio: '',
      completionRatio: '',
      imageRatio: '',
      audioRatio: '',
      audioCompletionRatio: '',
    },
  })
  const watchedValues = form.watch()
  let previewRequest = ''
  if (pricingMode === 'per-token' && watchedValues.name.trim()) {
    try {
      previewRequest = JSON.stringify({
        model_name: watchedValues.name.trim(),
        pricing: pricingFromDraft({
          ...watchedValues,
          billingMode: 'per-token',
        }),
      })
    } catch {
      // Incomplete numeric input is validated by the editor before saving.
    }
  }
  const debouncedPreviewRequest = useDebounce(previewRequest, 250)
  const pricePreview = useQuery({
    queryKey: ['model-pricing-preview', debouncedPreviewRequest],
    queryFn: () => previewModelPricing(JSON.parse(debouncedPreviewRequest)),
    enabled:
      Boolean(debouncedPreviewRequest) &&
      debouncedPreviewRequest === previewRequest,
    retry: false,
    refetchOnWindowFocus: false,
    meta: { errorToast: false },
  })
  const effectivePreview =
    previewRequest === debouncedPreviewRequest ? pricePreview.data : undefined
  const usageSchemaByModel = useMemo(
    () =>
      new Map(
        pricingModels.map((model) => [
          model.model_name,
          model.billing_usage_schema,
        ])
      ),
    [pricingModels]
  )
  const usageExamplesByModel = useMemo(
    () =>
      new Map(
        pricingModels.map((model) => [
          model.model_name,
          model.billing_usage_examples,
        ])
      ),
    [pricingModels]
  )
  const taskUsageSchema =
    usageSchema ??
    pluginVariants?.find((variant) => !variant.stale)?.usage_schema ??
    usageSchemaByModel.get(watchedValues.name.trim())
  const taskUsageExamples =
    usageExamplesByModel.get(watchedValues.name.trim()) ??
    pluginVariants?.find((variant) => !variant.stale)?.usage_examples
  const catalogModel = pricingModels.find(
    (model) => model.model_name === watchedValues.name.trim()
  )
  const modelCategory = getModelPricingCategory(catalogModel)
  const isVideoPricing = pricingMode === 'tiered_expr' && videoDraft !== null
  const videoConfig = useMemo(
    () =>
      isVideoPricing && videoDraft
        ? validateVideoPricing(videoDraft).config
        : undefined,
    [isVideoPricing, videoDraft]
  )
  const defaultTaskBillingExpr = useMemo(
    () =>
      taskUsageSchema
        ? generateTaskExprFromConfig(
            createDefaultTaskVisualConfig(taskUsageSchema),
            taskUsageSchema
          )
        : '',
    [taskUsageSchema]
  )
  const resolvedBillingExpr =
    taskUsageSchema &&
    (!billingExpr || billingExpr === DEFAULT_TOKEN_BILLING_EXPR)
      ? defaultTaskBillingExpr
      : billingExpr

  useEffect(() => {
    conversionGeneration.current += 1
    setConversionReason('')
    setPluginExpressions(editData?.pluginBillingExpr ?? {})
    setListPrices(editData?.listPrices ?? {})
    setVideoDraft(
      editData?.videoPricing || preferVideoPricing
        ? videoPricingDraft(editData?.videoPricing ?? undefined)
        : null
    )
    setWasConverted(false)
    setManualEntry(false)
    setManualConfirmOpen(false)
    setConversionPreview(null)

    if (editData) {
      form.reset({
        name: editData.name,
        price: editData.price || '',
        ratio: editData.ratio || '',
        cacheRatio: editData.cacheRatio || '',
        createCacheRatio: editData.createCacheRatio || '',
        completionRatio: editData.completionRatio || '',
        imageRatio: editData.imageRatio || '',
        audioRatio: editData.audioRatio || '',
        audioCompletionRatio: editData.audioCompletionRatio || '',
      })
      setPricingMode(initialPricingMode)
      setBillingExpr(initialBillingExpr)
      setRequestRuleExpr(editData.requestRuleExpr || '')
    } else {
      form.reset({
        name: '',
        price: '',
        ratio: '',
        cacheRatio: '',
        createCacheRatio: '',
        completionRatio: '',
        imageRatio: '',
        audioRatio: '',
        audioCompletionRatio: '',
      })
      setPricingMode(initialPricingMode)
      setBillingExpr(DEFAULT_TOKEN_BILLING_EXPR)
      setRequestRuleExpr('')
    }

    setEditorReloadToken((token) => token + 1)
  }, [
    editData,
    form,
    initialPricingMode,
    initialBillingExpr,
    preferVideoPricing,
  ])

  useEffect(() => {
    onDirtyChange?.(
      form.formState.isDirty ||
        pricingMode !== initialPricingMode ||
        billingExpr !== initialBillingExpr ||
        requestRuleExpr !== (editData?.requestRuleExpr ?? '') ||
        !modelListPricesEqual(listPrices, editData?.listPrices) ||
        JSON.stringify(videoDraft) !==
          JSON.stringify(
            editData?.videoPricing || preferVideoPricing
              ? videoPricingDraft(editData?.videoPricing ?? undefined)
              : null
          ) ||
        !pluginExpressionsEqual(pluginExpressions, editData?.pluginBillingExpr)
    )
  }, [
    onDirtyChange,
    form.formState.isDirty,
    pricingMode,
    billingExpr,
    requestRuleExpr,
    editData,
    initialPricingMode,
    initialBillingExpr,
    pluginExpressions,
    listPrices,
    videoDraft,
    preferVideoPricing,
  ])

  const previewRows = useMemo<PreviewRow[]>(() => {
    if (isVideoPricing) {
      if (!videoConfig) return []
      return [
        {
          key: 'video-duration',
          label: t('Video duration limits'),
          value: `${videoConfig.min_seconds}–${videoConfig.max_seconds} ${t('s')}`,
        },
        {
          key: 'video-price',
          label: t('Price per video'),
          value: t('From {{price}}', {
            price: formatPricingAmount(
              Math.min(...videoConfig.tiers.map((tier) => tier.price)),
              currency
            ),
          }),
        },
      ]
    }
    let previewLanes = {
      promptPrice,
      prices: lanePrices,
      enabled: laneEnabled,
    }
    if (pricingMode === 'per-token' && effectivePreview) {
      previewLanes = createInitialLaneState(
        pricingRow(watchedValues.name, effectivePreview.effective)
      )
    }
    return buildPreviewRows(
      watchedValues,
      pricingMode,
      resolvedBillingExpr,
      requestRuleExpr,
      previewLanes.promptPrice,
      previewLanes.prices,
      previewLanes.enabled,
      t,
      currency,
      effectivePreview?.cacheWriteMode,
      effectivePreview?.billingDetails
    )
  }, [
    resolvedBillingExpr,
    laneEnabled,
    lanePrices,
    pricingMode,
    promptPrice,
    requestRuleExpr,
    t,
    watchedValues,
    currency,
    effectivePreview,
    isVideoPricing,
    videoConfig,
  ])

  const warnings = useMemo(() => {
    const nextWarnings: string[] = []
    const hasConflict =
      !!editData?.price &&
      [
        editData.ratio,
        editData.completionRatio,
        editData.cacheRatio,
        editData.createCacheRatio,
        editData.imageRatio,
        editData.audioRatio,
        editData.audioCompletionRatio,
      ].some(hasValue)

    if (hasConflict) {
      nextWarnings.push(
        t(
          'This model has both fixed-price and token-price settings. Saving the current mode will rewrite the conflicting fields.'
        )
      )
    }

    if (
      pricingMode === 'per-token' &&
      toNumberOrNull(promptPrice) === null &&
      laneConfigs.some(
        ({ key }) => laneEnabled[key] && hasValue(lanePrices[key])
      )
    ) {
      nextWarnings.push(
        t('Input price is required before saving dependent prices.')
      )
    }

    if (
      pricingMode === 'per-token' &&
      laneEnabled.audioOutput &&
      !hasValue(lanePrices.audioInput)
    ) {
      nextWarnings.push(t('Audio output price requires an audio input price.'))
    }

    return nextWarnings
  }, [editData, laneEnabled, lanePrices, pricingMode, promptPrice, t])

  const validatePricingValues = useCallback(
    () =>
      isVideoPricing
        ? videoConfig !== undefined
        : !manualEntry || Boolean(billingExpr.trim()),
    [isVideoPricing, videoConfig, manualEntry, billingExpr]
  )

  const buildSubmitData = useCallback(
    (values: ModelPricingFormValues) => {
      const savedListPrices = { ...listPrices }
      if (savedListPrices.task_tiers) {
        const tiers = savedListPrices.task_tiers.filter(
          (tier) =>
            !tier.plugin ||
            !Object.hasOwn(editData?.pluginBillingExpr ?? {}, tier.plugin) ||
            Object.hasOwn(pluginExpressions, tier.plugin)
        )
        if (tiers.length) savedListPrices.task_tiers = tiers
        else delete savedListPrices.task_tiers
      }
      const data: ModelRatioData = {
        name: values.name.trim(),
        listPrices: savedListPrices,
        videoPricing:
          videoConfig ?? (editData?.videoPricing ? null : undefined),
        ...(editData?.pluginBillingExpr ||
        pluginVariants?.length ||
        Object.keys(pluginExpressions).length
          ? { pluginBillingExpr: pluginExpressions }
          : {}),
        billingMode: pricingMode,
        price: values.price || '',
        ratio: values.ratio || '',
        cacheRatio: values.cacheRatio || '',
        createCacheRatio: values.createCacheRatio || '',
        completionRatio: values.completionRatio || '',
        imageRatio: values.imageRatio || '',
        audioRatio: values.audioRatio || '',
        audioCompletionRatio: values.audioCompletionRatio || '',
      }

      if (pricingMode === 'tiered_expr' && !isVideoPricing) {
        data.billingExpr = resolvedBillingExpr
        data.requestRuleExpr = requestRuleExpr
      }

      return data
    },
    [
      pricingMode,
      requestRuleExpr,
      resolvedBillingExpr,
      pluginExpressions,
      editData,
      pluginVariants,
      isVideoPricing,
      listPrices,
      videoConfig,
    ]
  )

  const convertPricing = async () => {
    if (
      conversion.isPending ||
      conversionPreview ||
      billingExpr.trim() ||
      pricingMode === 'tiered_expr'
    ) {
      return
    }
    if (!(await form.trigger()) || !validatePricingValues()) return
    const draft = buildSubmitData(form.getValues())
    const generation = ++conversionGeneration.current
    setConversionReason('')
    try {
      const pricing = pricingFromDraft(draft)
      const result = await conversion.mutateAsync({
        model_name: draft.name,
        pricing,
      })
      if (generation !== conversionGeneration.current) return
      const current = buildSubmitData(form.getValues())
      if (
        current.name !== draft.name ||
        JSON.stringify(pricingFromDraft(current)) !== JSON.stringify(pricing)
      ) {
        setConversionReason(
          'Prices changed while preparing the conversion. Try again.'
        )
        return
      }
      if (result.unsupported_reason) {
        setConversionReason(result.unsupported_reason)
        return
      }
      if (!result.expression || !result.effective) {
        throw new Error(t('Failed to prepare pricing conversion'))
      }
      setConversionPreview({
        modelName: draft.name,
        effective: result.effective,
        expression: result.expression,
        draftFingerprint: JSON.stringify(draft),
        cacheWriteMode: result.cache_write_mode,
        billingDetails: result.billing_details,
      })
    } catch (error) {
      handleServerError(error, t('Failed to prepare pricing conversion'))
    }
  }

  const applyConversion = () => {
    if (!conversionPreview) return
    setConversionPreview(null)
    if (
      billingExpr.trim() ||
      pricingMode === 'tiered_expr' ||
      JSON.stringify(buildSubmitData(form.getValues())) !==
        conversionPreview.draftFingerprint
    ) {
      setConversionReason(
        'Prices changed while preparing the conversion. Try again.'
      )
      return
    }
    setBillingExpr(conversionPreview.expression)
    setWasConverted(true)
    setPricingMode('tiered_expr')
    setEditorReloadToken((token) => token + 1)
  }

  useImperativeHandle(
    ref,
    () => ({
      commitDraft: async () => {
        if (pricingMode !== 'tiered_expr') return null
        if (
          formElementRef.current?.querySelector('[data-billing-invalid="true"]')
        ) {
          return null
        }
        const amounts =
          formElementRef.current?.querySelectorAll<HTMLInputElement>(
            'input[data-pricing-amount]'
          )
        if (amounts && [...amounts].some((input) => !input.reportValidity())) {
          return null
        }
        const isValid = await form.trigger()
        if (!isValid || !validatePricingValues()) return null
        return buildSubmitData(form.getValues())
      },
    }),
    [form, validatePricingValues, buildSubmitData, pricingMode]
  )

  const toolPricing =
    editData?.name && !taskUsageSchema && !isVideoPricing ? (
      <ModelToolPricing key={editData.name} modelName={editData.name} />
    ) : null
  const expressionListPrices = useMemo(() => {
    if (pricingMode !== 'tiered_expr' || !resolvedBillingExpr) return {}
    const model = modelPricingDisplay({
      model_name: watchedValues.name,
      effective: {
        'billing_setting.billing_mode': 'tiered_expr',
        'billing_setting.billing_expr': combineBillingExpr(
          resolvedBillingExpr,
          requestRuleExpr
        ),
      },
      usage_schema: taskUsageSchema,
    })
    return getComparableModelListRates(
      model,
      getDynamicPricingSummary(model, {
        tokenUnit: 'M',
        groupRatioMultiplier: 1,
      })
    )
  }, [
    pricingMode,
    resolvedBillingExpr,
    requestRuleExpr,
    taskUsageSchema,
    watchedValues.name,
  ])
  const listPriceUnits =
    isVideoPricing || pricingMode !== 'tiered_expr'
      ? []
      : MODEL_LIST_PRICE_UNITS.filter(
          (unit) =>
            expressionListPrices[unit] !== undefined ||
            listPrices[unit] !== undefined
        )
  const expressionEditor = taskUsageSchema ? (
    <TaskUsagePricingEditor
      currency={currency}
      key={`${editorReloadToken}:${watchedValues.name}`}
      billingExpr={resolvedBillingExpr}
      requestRuleExpr={requestRuleExpr}
      usageSchema={taskUsageSchema}
      usageExamples={taskUsageExamples}
      originalPrices={taskOriginalPrices}
      onBillingExprChange={setBillingExpr}
      onRequestRuleExprChange={setRequestRuleExpr}
    />
  ) : (
    <TieredPricingEditor
      currency={currency}
      key={editorReloadToken}
      modelName={watchedValues.name}
      allowImagePricing={
        allowImagePricing ||
        modelCategory === 'image' ||
        catalogModel?.supported_endpoint_types?.includes('image-generation')
      }
      toolPricing={toolPricing}
      showMedia={
        modelCategory === 'multimodal' ||
        modelCategory === 'image' ||
        modelCategory === 'audio'
      }
      billingExpr={billingExpr}
      requestRuleExpr={requestRuleExpr}
      onBillingExprChange={setBillingExpr}
      onRequestRuleExprChange={setRequestRuleExpr}
    />
  )

  const showActions = Boolean(onSave)

  return (
    <div
      className={cn(
        'bg-background flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border',
        className
      )}
    >
      {!embedded && (
        <div className='border-b p-4'>
          <div className='flex flex-wrap items-start justify-between gap-3'>
            <div className='min-w-0'>
              <h3 className='truncate text-base font-medium'>
                {isEditMode ? t('Edit model pricing') : t('Add model pricing')}
              </h3>
            </div>
          </div>
        </div>
      )}

      <Form {...form}>
        <form
          ref={formElementRef}
          onSubmit={(event) => event.preventDefault()}
          className='flex min-h-0 flex-1 flex-col'
          autoComplete='off'
        >
          <div
            role='region'
            aria-label={
              isEditMode ? t('Edit model pricing') : t('Add model pricing')
            }
            className='@container/pricing-editor min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-6'
          >
            {scrollHeader && (
              <div className='mb-4 space-y-3'>{scrollHeader}</div>
            )}
            <div className='grid min-w-0 items-start gap-4 @min-[960px]/pricing-editor:grid-cols-[minmax(0,1fr)_260px]'>
              <FieldGroup className='min-w-0'>
                {warnings.length > 0 && (
                  <Alert variant='destructive'>
                    <AlertTriangle data-icon='inline-start' />
                    <AlertDescription>
                      <div className='flex flex-col gap-1'>
                        {warnings.map((warning) => (
                          <span key={warning}>{warning}</span>
                        ))}
                      </div>
                    </AlertDescription>
                  </Alert>
                )}

                {!embedded && (
                  <FormField
                    control={form.control}
                    name='name'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Model name')}</FormLabel>
                        <FormControl>
                          <Input
                            placeholder={t('gpt-4')}
                            {...field}
                            disabled={isEditMode}
                          />
                        </FormControl>
                        <FormDescription>
                          {t(
                            'The exact model identifier as used in API requests.'
                          )}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                <PricingCurrencySelector siteCurrency={siteCurrency} />

                <TaskPluginPricingEditor
                  key={`${editorReloadToken}:${watchedValues.name}`}
                  variants={isVideoPricing ? [] : (pluginVariants ?? [])}
                  expressions={pluginExpressions}
                  onChange={setPluginExpressions}
                  modelExpression={combineBillingExpr(
                    resolvedBillingExpr,
                    requestRuleExpr
                  )}
                  modelBillingMode={
                    pricingMode === 'tiered_expr' ? 'tiered_expr' : 'ratio'
                  }
                  currency={currency}
                  originalPrices={taskOriginalPrices}
                >
                  <section
                    aria-label={t('Billing expression')}
                    className='min-w-0 space-y-4'
                  >
                    <h3 className='text-sm font-semibold'>
                      {t('Billing expression')}
                    </h3>
                    {pricingMode !== 'tiered_expr' ? (
                      <Alert>
                        <AlertTriangle aria-hidden='true' className='size-4' />
                        <AlertDescription className='space-y-3'>
                          <p>
                            {t(
                              'Convert the historical prices to a billing expression before editing.'
                            )}
                          </p>
                          <Button
                            type='button'
                            variant='outline'
                            size='sm'
                            disabled={conversion.isPending}
                            onClick={() => void convertPricing()}
                          >
                            {conversion.isPending
                              ? t('Preparing conversion...')
                              : t('Convert to expression')}
                          </Button>
                          {conversionReason && (
                            <div className='space-y-2'>
                              <p role='status'>{t(conversionReason)}</p>
                              <Button
                                type='button'
                                variant='outline'
                                size='sm'
                                onClick={() => setManualConfirmOpen(true)}
                              >
                                {t('Set expression manually')}
                              </Button>
                            </div>
                          )}
                        </AlertDescription>
                      </Alert>
                    ) : (
                      <>
                        {wasConverted && (
                          <p className='text-muted-foreground text-xs'>
                            {t(
                              'After conversion, expression reservation and rounding rules apply. Effective unit prices are preserved; individual rounded charges may differ.'
                            )}
                          </p>
                        )}
                        {manualEntry &&
                          !isVideoPricing &&
                          !billingExpr.trim() && (
                            <p className='text-muted-foreground text-xs'>
                              {t('Enter the new prices before saving.')}
                            </p>
                          )}
                        <div className='flex items-start justify-between gap-4 rounded-md border px-3 py-2.5'>
                          <div className='space-y-1'>
                            <FieldLabel htmlFor={videoPriceSwitchId}>
                              {t('Per-call video pricing')}
                            </FieldLabel>
                            <FieldDescription className='text-xs'>
                              {t(
                                'Set prices and duration limits by video resolution.'
                              )}
                            </FieldDescription>
                          </div>
                          <Switch
                            id={videoPriceSwitchId}
                            checked={isVideoPricing}
                            onCheckedChange={(checked) =>
                              setVideoDraft(
                                checked
                                  ? videoPricingDraft(
                                      editData?.videoPricing ?? undefined
                                    )
                                  : null
                              )
                            }
                          />
                        </div>
                        {videoDraft ? (
                          <VideoPricingEditor
                            key={editorReloadToken}
                            value={videoDraft}
                            onChange={setVideoDraft}
                            currency={currency}
                          />
                        ) : (
                          expressionEditor
                        )}
                      </>
                    )}
                  </section>
                </TaskPluginPricingEditor>
                <ModelListPriceEditor
                  value={listPrices}
                  onChange={setListPrices}
                  units={listPriceUnits}
                  currentPrices={expressionListPrices}
                  currency={currency}
                />
                {pricingMode === 'tiered_expr' &&
                  !isVideoPricing &&
                  !taskUsageSchema && (
                    <TokenTierListPriceEditor
                      expression={resolvedBillingExpr}
                      value={listPrices}
                      onChange={setListPrices}
                      currency={currency}
                      modelUnits={listPriceUnits}
                    />
                  )}
              </FieldGroup>

              <aside
                aria-label={t('Preview')}
                className='bg-muted/20 min-w-0 rounded-lg border @min-[960px]/pricing-editor:sticky @min-[960px]/pricing-editor:top-0'
              >
                <div className='border-b px-3 py-2'>
                  <div className='text-sm font-medium'>{t('Preview')}</div>
                </div>
                <div className='divide-y'>
                  {pricingMode === 'per-token' && !effectivePreview && (
                    <p
                      className='text-muted-foreground px-3 py-2 text-xs'
                      role='status'
                    >
                      {pricePreview.isError
                        ? t('Failed to load model pricing')
                        : t('Loading...')}
                    </p>
                  )}
                  {(pricingMode !== 'per-token' || effectivePreview) &&
                    previewRows.map((row) => (
                      <div key={row.key} className='grid gap-1 px-3 py-2.5'>
                        <span className='text-muted-foreground text-xs'>
                          {row.label}
                        </span>
                        <span
                          className={cn(
                            'min-w-0 text-sm',
                            row.multiline
                              ? 'font-mono text-xs leading-5 break-words whitespace-pre-wrap'
                              : 'truncate'
                          )}
                        >
                          {row.value}
                        </span>
                      </div>
                    ))}
                </div>
              </aside>
            </div>
          </div>
          {showActions && (
            <div className='bg-background/95 supports-[backdrop-filter]:bg-background/80 shrink-0 border-t p-3 backdrop-blur'>
              <div className='flex flex-col-reverse gap-2 sm:flex-row sm:justify-end'>
                {onSave && (
                  <Button
                    type='button'
                    onClick={onSave}
                    disabled={
                      isSaving ||
                      pricingMode !== 'tiered_expr' ||
                      (manualEntry && !isVideoPricing && !billingExpr.trim())
                    }
                    className='w-full sm:w-auto'
                  >
                    <Save data-icon='inline-start' />
                    {isSaving ? t('Saving...') : t('Save model prices')}
                  </Button>
                )}
              </div>
            </div>
          )}
        </form>
      </Form>
      <ConfirmDialog
        open={manualConfirmOpen}
        onOpenChange={setManualConfirmOpen}
        title={t('Set expression manually')}
        desc={t(
          'The new expression will take effect when you save the model prices. Review the new rates and rules before saving.'
        )}
        confirmText={t('Edit expression')}
        handleConfirm={() => {
          setManualConfirmOpen(false)
          setManualEntry(true)
          setBillingExpr('')
          setRequestRuleExpr('')
          setPricingMode('tiered_expr')
          setEditorReloadToken((token) => token + 1)
        }}
      />
      {conversionPreview && (
        <PricingConversionDialog
          preview={conversionPreview}
          currency={currency}
          onCancel={() => {
            conversionGeneration.current += 1
            setConversionPreview(null)
            setConversionReason('')
          }}
          onConfirm={applyConversion}
        />
      )}
    </div>
  )
})
