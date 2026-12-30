import { CancelledError, useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import { useFundingPreference } from '@/features/agent-platform/runs/hooks/funding-preference'
import { getApiKeys } from '@/features/keys/api'
import { API_KEY_STATUS } from '@/features/keys/constants'
import { getUserModels } from '@/features/playground/api'
import { getPricing } from '@/features/pricing/api'
import { ENDPOINT_TYPES } from '@/features/pricing/constants'
import type { PricingModel } from '@/features/pricing/types'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

type CanvasKey = {
  id: number
  name: string
  groups: string[]
  limits?: string[]
}

async function personalKeys(
  group: string,
  signal: AbortSignal
): Promise<CanvasKey[]> {
  const keys = new Map<number, CanvasKey>()
  const size = 100
  for (let p = 1; ; p++) {
    if (signal.aborted) throw new CancelledError()
    const { data } = requireServerSuccess(await getApiKeys({ p, size }))
    if (!data?.items?.length) break
    const now = Math.floor(Date.now() / 1000)
    for (const item of data.items) {
      if (
        item.team_id ||
        !Number.isSafeInteger(item.id) ||
        item.id <= 0 ||
        item.status !== API_KEY_STATUS.ENABLED ||
        (item.expired_time !== -1 && item.expired_time <= now) ||
        (!item.unlimited_quota && !(item.remain_quota > 0))
      ) {
        continue
      }
      const explicitGroups = item.group === 'auto' ? item.auto_groups : null
      keys.set(item.id, {
        id: item.id,
        name: item.name,
        groups: explicitGroups?.length ? explicitGroups : [item.group || group],
        limits: item.model_limits_enabled
          ? (item.model_limits ?? '').split(',')
          : undefined,
      })
    }
    if (!Number.isSafeInteger(data.total) || p * size >= data.total) break
  }
  return [...keys.values()]
}

export type GenerationKind = 'image' | 'video' | 'text'

function generationKind(
  name: string,
  item?: PricingModel
): GenerationKind | undefined {
  // A fallback text modality must not hide unconfigured generation models.
  if (item?.modality && item.modality_configured !== false) {
    if (item.modality === 'image' || item.modality === 'video') {
      return item.modality
    }
    if (item.modality === 'text' || item.modality === 'multimodal') {
      return 'text'
    }
    return
  }
  const category = item?.model_category
  const endpoints = item?.supported_endpoint_types
  const outputs = item?.output_modalities
  // A shared image route cannot override an explicit text-only output.
  if (outputs?.length) {
    if (outputs.includes('video')) return 'video'
    if (outputs.includes('image')) return 'image'
    if (outputs.includes('text')) return 'text'
    return
  }
  if (category === 'video' || category === 'image') return category
  if (category === 'audio') return
  if (
    item?.video_pricing ||
    endpoints?.includes(ENDPOINT_TYPES.OPENAI_VIDEO) ||
    /video[- ]generation|视频生成/i.test(item?.tags ?? '') ||
    /seedance|sora-\d|veo[-._\d]|kling|jimeng|vidu|hailuo|magi-2|grok-imagine-video|wanx?\d\.\d-(?:video|t2v|i2v|kf2v)/i.test(
      name
    )
  ) {
    return 'video'
  }
  if (
    endpoints?.includes(ENDPOINT_TYPES.IMAGE_GENERATION) ||
    /image[- ]generation|图片生成|图像生成/i.test(item?.tags ?? '') ||
    /seedream|gpt-image|dall-e|qwen-image|z-image|imagen-|flux[.-]|wanx?\d\.\d-(?:image|t2i|i2i)|grok-imagine-image|stable-diffusion|nano-banana/i.test(
      name
    )
  ) {
    return 'image'
  }
  if (
    category === 'other' ||
    /embed|rerank|whisper|tts|transcrib/i.test(name)
  ) {
    return
  }
  if (
    category === 'text' ||
    category === 'multimodal' ||
    endpoints?.includes(ENDPOINT_TYPES.OPENAI) ||
    /^(?:.*\/)?(?:gpt-|claude|gemini|qwen|doubao|deepseek|kimi|glm-|llama|mistral|grok)/i.test(
      name
    )
  ) {
    return 'text'
  }
}

async function generationCatalog() {
  const { data, group_ratio } = requireServerSuccess(await getPricing())
  const pricingModels = (data ?? []).map((item) => ({ ...item, group_ratio }))
  const kinds = new Map(
    pricingModels.map((item) => [
      item.model_name,
      generationKind(item.model_name, item),
    ])
  )
  return { pricingModels, group_ratio, kinds }
}

export function useGenerationOptions(
  userId: number,
  kind: GenerationKind = 'image'
) {
  const session = useAuthStore((state) => state.auth.session?.sid)
  const user = useAuthStore((state) => state.auth.user)
  const preference = useFundingPreference(userId)
  const enabled = Boolean(session && userId > 0 && user?.id === userId)
  const scope = ['canvas-options', userId, session]
  const [choice, setChoice] = useState<{
    session?: string
    keyId: number
    models: Partial<Record<GenerationKind, string>>
  }>()
  const selection = choice?.session === session ? choice : undefined
  const group = user?.group || 'default'
  const directory = useQuery({
    queryKey: [...scope, 'keys', group],
    enabled,
    queryFn: ({ signal }) => personalKeys(group, signal),
    gcTime: 0,
    retry: false,
    meta: { errorToast: false },
  })
  const available = enabled && !directory.isError ? directory.data : undefined
  const keys = useMemo(
    () => available?.map(({ id, name }) => ({ id, name })) ?? [],
    [available]
  )
  const selectedId = selection?.keyId ?? Number(preference.id)
  const key =
    available?.find((item) => item.id === selectedId) ?? available?.[0]
  const groups = key?.groups ?? []
  const modelsQuery = useQuery({
    queryKey: [...scope, 'models', groups],
    enabled: groups.length > 0,
    queryFn: async () => {
      const pages = await Promise.all(groups.map((name) => getUserModels(name)))
      return [...new Set(pages.flat().map((item) => item.value))]
    },
    gcTime: 0,
    retry: false,
    meta: { errorToast: false },
  })
  const catalog = useQuery({
    queryKey: [...scope, 'catalog'],
    enabled,
    queryFn: generationCatalog,
    staleTime: 60_000,
    retry: false,
    meta: { errorToast: false },
  })
  const { categories, aliases } = useMemo(() => {
    const categories: Record<GenerationKind, string[]> = {
      image: [],
      video: [],
      text: [],
    }
    const aliases: string[] = []
    if (key && !modelsQuery.isError) {
      const limits = key.limits && new Set(key.limits)
      for (const name of modelsQuery.data ?? []) {
        if (!name || name.length > 512 || (limits && !limits.has(name))) {
          continue
        }
        const category = catalog.data?.kinds.has(name)
          ? catalog.data.kinds.get(name)
          : generationKind(name)
        if (category) categories[category].push(name)
        else aliases.push(name)
      }
    }
    return { categories, aliases }
  }, [key, catalog.data, modelsQuery.data, modelsQuery.isError])
  const models = categories[kind]
  const selected = selection?.keyId === key?.id ? selection?.models : undefined
  const picked = selected?.[kind]
  const model =
    picked && (models.includes(picked) || aliases.includes(picked))
      ? picked
      : (models[0] ?? '')

  return {
    keys,
    keyId: key?.id ?? null,
    selectedGroup: key?.groups.length === 1 ? key.groups[0] : undefined,
    pricingModels: catalog.data?.pricingModels ?? [],
    group_ratio: catalog.data?.group_ratio ?? {},
    setKeyId(id: number) {
      if (keys.some((candidate) => candidate.id === id)) {
        setChoice({ session, keyId: id, models: {} })
      }
    },
    models,
    imageModels: categories.image,
    videoModels: categories.video,
    textModels: categories.text,
    aliases,
    model,
    setModel(name: string) {
      if (key && (models.includes(name) || aliases.includes(name))) {
        setChoice({
          session,
          keyId: key.id,
          models: { ...selected, [kind]: name },
        })
      }
    },
    loading: directory.isLoading || modelsQuery.isLoading || catalog.isLoading,
    error: directory.isError || modelsQuery.isError,
    retry() {
      if (!enabled) return
      void directory.refetch()
      if (key) void modelsQuery.refetch()
      void catalog.refetch()
    },
  }
}
