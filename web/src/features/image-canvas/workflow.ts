import { t } from 'i18next'
import { nanoid } from 'nanoid'

import { normalizeVideoResolution } from '@/features/model-pricing/video-pricing'
import { isUnconfiguredTaskUsageModel } from '@/features/pricing/lib/dynamic-price'
import type { PricingModel } from '@/features/pricing/types'

import { maxCopyReferences } from './copywriting'
import type { Step, DisplayedItem } from './document'
import { availableRatios, maxImageReferences } from './generation'
import type { useGenerationOptions } from './use-generation-options'
import { isVideoReferenceUrl, videoOptions } from './video'
import { ratios as sceneRatios } from './whitebox/scene'

export type Options = ReturnType<typeof useGenerationOptions>
export type StepInput = {
  source: string
  kind: 'image' | 'video' | 'text' | 'first' | 'last'
  value?: DisplayedItem['content']
}
export type Plan = {
  keyId: number
  steps: Step[]
  reference?: string
  videoUrl?: string
  inputs?: Map<string, StepInput[]>
  urls?: Map<string, string>
}

export function modelNames(options: Options, kind: Step['kind']) {
  if (kind === 'video') return options.videoModels
  if (kind === 'image') return options.imageModels
  return options.textModels
}

export function sceneRatio(step: Step) {
  return sceneRatios.find((ratio) => ratio === step.ratio) ?? sceneRatios[0]
}
function acceptsImage(model: string, price?: PricingModel) {
  if (!maxCopyReferences(model)) return false
  if (price?.modality && price.modality_configured !== false) {
    return (
      price.modality === 'multimodal' ||
      !!price.capabilities?.includes('vision')
    )
  }
  return !!(
    !price?.input_modalities?.length ||
    price.input_modalities.includes('image') ||
    price.capabilities?.includes('vision')
  )
}
export function newStep(kind: Step['kind'], options: Options): Step {
  return {
    id: nanoid(),
    kind,
    model:
      (kind === 'scene' ? sceneModel(options) : modelNames(options, kind)[0]) ??
      '',
    prompt: '',
    useImage: kind !== 'text',
  }
}

function sceneModel(options: Options) {
  const models = options.textModels
  const vision = models.filter((name) =>
    acceptsImage(
      name,
      options.pricingModels.find((p) => p.model_name === name)
    )
  )
  return (
    vision.find((name) => /qwen(?:2\.5|3)[-.]?vl[:-](?:7|8)b\b/i.test(name)) ??
    vision.find((name) => /qwen.*vl|qwen[3-9]\.\d.*vision/i.test(name)) ??
    vision.find((name) => {
      const price = options.pricingModels.find((p) => p.model_name === name)
      return (
        maxCopyReferences(name) > 1 ||
        price?.modality === 'multimodal' ||
        ((!price?.modality || price.modality_configured === false) &&
          price?.input_modalities?.includes('image'))
      )
    }) ??
    vision[0] ??
    models[0]
  )
}

export function resolveImage(step: Step) {
  const ratios = availableRatios(step.model)
  return {
    ratios,
    ratio: ratios.find((value) => value === step.ratio) ?? ratios[0],
  }
}

export function resolveVideo(step: Step) {
  const config = videoOptions(step.model)
  const ratio =
    config.ratios.find((value) => value === (step.ratio ?? '16:9')) ??
    config.ratios[0]
  const resolution =
    config.resolutions.find((value) => value === (step.resolution ?? '720p')) ??
    config.resolutions[0]
  const seconds =
    config.seconds.find((value) => value === (step.seconds ?? 5)) ??
    config.seconds[0]
  return { config, ratio, resolution, seconds }
}

export function operation(step: Step, hasImage: boolean, videoUrl?: string) {
  if (step.kind === 'scene') {
    return hasImage ? t('Image to 3D white model') : t('Text to 3D white model')
  }
  if (step.kind === 'text') return t('Copywriting')
  if (step.kind === 'image') {
    return step.useImage && hasImage ? t('Image to image') : t('Text to image')
  }
  if (videoUrl || step.requireVideo) return t('Reference video')
  return step.useImage && hasImage ? t('Image to video') : t('Text to video')
}

export function applicablePrice(
  step: Step,
  options: Options
): PricingModel | undefined {
  const model = options.pricingModels.find(
    (item) => item.model_name === step.model
  )
  if (!model?.video_pricing || step.kind !== 'video') return model
  const { seconds, resolution } = resolveVideo(step)
  const tiers = model.video_pricing.tiers.filter(
    (row) =>
      normalizeVideoResolution(row.resolution) === resolution &&
      seconds >= row.min_seconds &&
      seconds <= row.max_seconds
  )
  return { ...model, video_pricing: { ...model.video_pricing, tiers } }
}

export function stepInputs(plan: Plan, step: Step) {
  const links = plan.inputs?.get(step.id) ?? []
  let videoUrl = plan.videoUrl
  if (plan.inputs) {
    videoUrl = step.requireVideo ? plan.urls?.get(step.id)?.trim() : undefined
  }
  const videos = links.filter((i) => i.kind === 'video')
  const images =
    links.filter((i) => i.kind !== 'video' && i.kind !== 'text').length +
    Number(!!plan.reference && step.useImage)
  const text = links.filter((i) => i.kind === 'text')
  return { links, videos, images, text, videoUrl }
}

// Check all known input types, Key restrictions and pricing before charging
// anything. Generated prompt lengths are checked again as results arrive.
export function stepIssue(plan: Plan, options: Options, step: Step) {
  if (
    !step.model ||
    !(
      modelNames(options, step.kind).includes(step.model) ||
      options.aliases.includes(step.model)
    )
  ) {
    return t('Choose an active personal Key and a model for each step.')
  }
  const price = applicablePrice(step, options)
  if (price?.video_pricing && !price.video_pricing.tiers.length) {
    return t(
      'No price for this resolution and duration. Choose another combination.'
    )
  }
  if (price && !price.video_pricing && isUnconfiguredTaskUsageModel(price)) {
    return t('Pricing is not configured for this model.')
  }
  const { videos, images, text, videoUrl } = stepInputs(plan, step)
  if (step.kind === 'scene' && !images && !text.length && !step.prompt.trim()) {
    return t('Describe a pose or upload a reference image.')
  }
  if (!text.length && !step.prompt.trim() && step.kind !== 'scene') {
    return t('Enter a prompt or add a copywriting step first.')
  }
  const known = [
    step.prompt,
    ...text.map(({ value }) =>
      value?.kind === 'text' || value?.kind === 'note' ? value.text : ''
    ),
  ]
  if (
    known
      .map((s) => s.trim())
      .filter(Boolean)
      .join('\n\n').length > 4000
  ) {
    return t('The combined prompt must contain 1 to 4,000 characters.')
  }
  if (
    !images &&
    (step.requireImage || /-(i2v|kf2v|i2i)(?:-|$)/i.test(step.model))
  ) {
    return t('Upload reference image')
  }
  let limit = 0
  if (step.kind === 'video') {
    const { config } = resolveVideo(step)
    if (
      (step.requireVideo && !videoUrl) ||
      (videoUrl && (!config.video || !isVideoReferenceUrl(videoUrl)))
    ) {
      return t('Choose a compatible video model and enter an HTTPS video URL.')
    }
    if (
      videos.some(
        ({ value }) =>
          value?.kind === 'video' &&
          value.asset === undefined &&
          value.keyId !== plan.keyId
      )
    ) {
      return t(
        'Use the original Key for a full video reference or choose a frame.'
      )
    }
    const tasks = videos.flatMap(({ value }) =>
      value?.kind === 'video' && value.taskId ? [value.taskId] : []
    )
    if (
      tasks.length !== new Set(tasks).size ||
      videos.length + Number(!!videoUrl) > config.maxVideos
    ) {
      return t(
        'Choose a compatible video model, use a frame or remove extra video references.'
      )
    }
    limit = config.image ? config.maxImages : 0
  } else if (step.kind === 'image') {
    limit = maxImageReferences(step.model)
  } else if (acceptsImage(step.model, price)) {
    limit = maxCopyReferences(step.model)
  }
  if (images && !limit && step.kind === 'scene') {
    return t('Select a vision model to use reference images.')
  }
  if (images && !limit) {
    return t('This model does not support reference images.')
  }
  if (images > limit) return t('Too many reference images for this model.')
}

export function planIssue(plan: Plan, options: Options) {
  if (
    !plan.keyId ||
    plan.keyId !== options.keyId ||
    options.error ||
    options.loading ||
    !plan.steps.length
  ) {
    return t('Choose an active personal Key and a model for each step.')
  }
  for (const step of plan.steps) {
    const issue = stepIssue(plan, options, step)
    if (issue) return issue
  }
}

export function stepPrompt(step: Step, copy: string) {
  const prompt = [step.prompt.trim(), copy.trim()].filter(Boolean).join('\n\n')
  if ((!prompt && step.kind !== 'scene') || prompt.length > 4000) {
    throw new Error(
      t('The combined prompt must contain 1 to 4,000 characters.')
    )
  }
  return prompt
}
