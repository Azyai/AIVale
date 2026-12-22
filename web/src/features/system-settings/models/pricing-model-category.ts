import type { ModelPricingCategory } from '@/features/pricing/constants'
import { compileBillingExpression } from '@/features/pricing/lib/billing-expression/parser'
import { parseTags } from '@/features/pricing/lib/filters'
import type { PricingModel } from '@/features/pricing/types'

export {
  MODEL_PRICING_CATEGORIES,
  type ModelPricingCategory,
} from '@/features/pricing/constants'

export function getModelPricingCategory(
  model?: PricingModel
): ModelPricingCategory {
  if (!model) return 'other'
  if (model.model_category) return model.model_category

  const endpoints = model.supported_endpoint_types ?? []
  const tags = new Set(parseTags(model.tags).map((tag) => tag.toLowerCase()))
  const inputs = model.input_modalities ?? []
  const outputs = model.output_modalities ?? []
  const includesTag = (...values: string[]) =>
    values.some((value) => tags.has(value))

  if (
    model.video_pricing ||
    endpoints.includes('openai-video') ||
    outputs.includes('video') ||
    includesTag('video generation', 'video-generation', '视频生成')
  ) {
    return 'video'
  }

  if (
    endpoints.includes('image-generation') ||
    includesTag('image generation', 'image-generation', '图片生成', '图像生成')
  ) {
    return 'image'
  }

  if (
    includesTag('audio generation', 'audio-generation', 'speech', '语音生成') ||
    (outputs.length === 1 &&
      outputs.includes('audio') &&
      !inputs.includes('image'))
  ) {
    return 'audio'
  }

  const expression =
    model.billing_expr && compileBillingExpression(model.billing_expr)
  const hasMediaPrices =
    expression &&
    expression.status === 'ready' &&
    (
      [
        'img',
        'img_o',
        'img_cr',
        'ai',
        'ai_cr',
        'ao',
        'vi',
        'vi_cr',
        'vo',
      ] as const
    ).some((name) => expression.variables.has(name))

  if (
    includesTag('multimodal', 'vision', '多模态', '视觉') ||
    [...inputs, ...outputs].some((modality) => modality !== 'text') ||
    model.capabilities?.includes('vision') ||
    model.image_ratio != null ||
    model.audio_ratio != null ||
    model.audio_completion_ratio != null ||
    hasMediaPrices
  ) {
    return 'multimodal'
  }

  return inputs.includes('text') ||
    outputs.includes('text') ||
    includesTag('text', 'chat', '文本', '对话') ||
    endpoints.some((endpoint) =>
      [
        'openai',
        'openai-response',
        'openai-response-compact',
        'anthropic',
        'gemini',
      ].includes(endpoint)
    )
    ? 'text'
    : 'other'
}
