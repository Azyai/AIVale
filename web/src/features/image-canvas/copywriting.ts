import { t } from 'i18next'
import { z } from 'zod'

import { createServerError } from '@/lib/server-error-message'

import {
  canvasRelay,
  imageInputs,
  readImage,
  type GenerationRequest,
} from './generation'

const chatResponse = z.object({
  error: z.unknown().optional(),
  choices: z.array(z.unknown()).optional(),
})
const choice = z.object({
  finish_reason: z.string().nullish(),
  message: z.object({
    refusal: z.string().nullish(),
    content: z.union([
      z.string(),
      z.array(z.object({ type: z.string(), text: z.string().optional() })),
    ]),
  }),
})

// Keep the inline request bounded even with 10 MB canvas images.
export function maxCopyReferences(model: string): number {
  if (/gpt-3\.5|deepseek-(?:chat|reasoner|v3|r1)/i.test(model)) return 0
  if (
    /gpt-(?:4o|4\.1|5)|claude|gemini|qwen.*vl|doubao.*(?:vision|seed)|glm.*v|vision|multimodal/i.test(
      model
    )
  ) {
    return 8
  }
  return 1
}

export async function requestCanvasChat(
  input: GenerationRequest,
  system: string,
  options?: { imagePrompt: string; requireComplete: boolean }
): Promise<string> {
  const model = input.model.trim()
  const images = imageInputs(input, maxCopyReferences(model))
  const prompt =
    input.prompt.trim() || (images.length ? options?.imagePrompt : undefined)
  if (!model || model.length > 512 || !prompt || prompt.length > 8000) {
    throw new Error(t('Check your model and prompt.'))
  }
  const payload = await canvasRelay(input, {
    path: '/pg/canvas/chat/completions',
    body: async () => ({
      model,
      stream: false,
      ...(options?.requireComplete && /qwen/i.test(model)
        ? { temperature: 0 }
        : {}),
      messages: [
        { role: 'system', content: system },
        {
          role: 'user',
          content: images.length
            ? [
                { type: 'text', text: prompt },
                ...(await Promise.all(
                  images.map(async (image) => ({
                    type: 'image_url',
                    image_url: { url: await readImage(image, input.signal) },
                  }))
                )),
              ]
            : prompt,
        },
      ],
    }),
  })
  const result = chatResponse.safeParse(payload).data
  if (result?.error) throw createServerError(payload)
  const first = choice.safeParse(result?.choices?.[0]).data
  if (
    options?.requireComplete &&
    (!first ||
      first.message.refusal ||
      (first.finish_reason != null && first.finish_reason !== 'stop'))
  ) {
    throw new Error(t('The model did not return a complete scene.'))
  }
  const content = first?.message.content
  const text =
    typeof content === 'string'
      ? content.trim()
      : content
          ?.filter((part) => part.type === 'text')
          .map((part) => part.text)
          .join('')
          .trim()
  if (!text) throw new Error(t('The model returned no text.'))
  return text
}

export async function generateCopy(input: GenerationRequest): Promise<string> {
  const text = await requestCanvasChat(
    input,
    'Write finished copy in the requested language, or in the language of the brief by default. Return only the copy, with no preamble. Keep it under 8000 characters.'
  )
  if (text.length <= 8000) return text
  // Keep the truncation visible on the canvas without splitting a surrogate pair.
  return `${text
    .slice(0, 7999)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd()}…`
}
