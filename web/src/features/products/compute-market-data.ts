import { Cpu, FileCheck2, ListFilter, Server } from 'lucide-react'

import type { ComputeProfileId } from './compute-market-performance'

export const COMPUTE_STEPS = [
  {
    titleKey: 'Choose a specification',
    descriptionKey: 'Compare accelerators and workloads',
    icon: ListFilter,
  },
  {
    titleKey: 'Configure instance',
    descriptionKey: 'Choose a runtime and rental period',
    icon: Cpu,
  },
  {
    titleKey: 'Review estimate',
    descriptionKey: 'Check the configuration and cost',
    icon: FileCheck2,
  },
  {
    titleKey: 'Instance management',
    descriptionKey: 'See delivery, stopping, and release',
    icon: Server,
  },
] as const

export const COMPUTE_WORKLOADS = {
  training: 'Model training',
  inference: 'Model inference',
  creative: 'Creative production',
  development: 'Development and experimentation',
} as const

export type ComputeWorkload = keyof typeof COMPUTE_WORKLOADS

export const COMPUTE_PLATFORMS = {
  ascend: {
    labelKey: 'Huawei Ascend',
    accelerator: 'NPU',
    images: ['PyTorch + CANN', 'MindSpore + CANN'],
  },
  nvidia: {
    labelKey: 'NVIDIA',
    accelerator: 'GPU',
    images: ['PyTorch + CUDA', 'ComfyUI + CUDA'],
  },
  cambricon: {
    labelKey: 'Cambricon',
    accelerator: 'MLU',
    images: ['Cambricon PyTorch', 'Cambricon MagicMind'],
  },
} as const

export type ComputePlatform = keyof typeof COMPUTE_PLATFORMS

export type ComputeAccelerator = {
  id: ComputeProfileId
  name: string
  platform: ComputePlatform
  memory?: number
  cardCounts: readonly number[]
  workloads: readonly ComputeWorkload[]
  source?: string
}

const multiCard = [1, 2, 4, 8]
const hgxSpecifications =
  'https://docs.nvidia.com/enterprise-reference-architectures/hgx-ai-factory-h100-h200-b200/latest/components.html'
const blackwellArchitecture =
  'https://images.nvidia.com/aem-dam/Solutions/geforce/blackwell/nvidia-rtx-blackwell-gpu-architecture.pdf'

export const COMPUTE_ACCELERATORS: readonly ComputeAccelerator[] = [
  {
    id: 'ascend-910b',
    name: 'Ascend 910B',
    platform: 'ascend',
    cardCounts: [1, 2, 4, 8, 16],
    workloads: ['training', 'inference'],
  },
  {
    id: 'h100',
    name: 'NVIDIA H100 SXM',
    platform: 'nvidia',
    memory: 80,
    cardCounts: multiCard,
    workloads: ['training', 'inference'],
    source: 'https://www.nvidia.com/en-us/data-center/h100/',
  },
  {
    id: 'rtx-4090',
    name: 'GeForce RTX 4090',
    platform: 'nvidia',
    memory: 24,
    cardCounts: [1, 2, 4],
    workloads: ['creative', 'development'],
    source: blackwellArchitecture,
  },
  {
    id: 'mlu370-x8',
    name: 'Cambricon MLU370-X8',
    platform: 'cambricon',
    memory: 48,
    cardCounts: multiCard,
    workloads: ['training', 'inference'],
    source:
      'https://www.cambricon.com/index.php?a=lists&c=index&catid=406&m=content',
  },
  {
    id: 'ascend-910c',
    name: 'Ascend 910C',
    platform: 'ascend',
    cardCounts: [1, 4, 8, 16],
    workloads: ['training', 'inference'],
  },
  {
    id: 'rtx-5090',
    name: 'GeForce RTX 5090',
    platform: 'nvidia',
    memory: 32,
    cardCounts: [1, 2, 4],
    workloads: ['creative', 'training'],
    source: blackwellArchitecture,
  },
  {
    id: 'l40s',
    name: 'NVIDIA L40S',
    platform: 'nvidia',
    memory: 48,
    cardCounts: multiCard,
    workloads: ['creative', 'inference'],
    source: 'https://www.nvidia.com/en-us/data-center/l40s/',
  },
  {
    id: 'h200',
    name: 'NVIDIA H200 SXM',
    platform: 'nvidia',
    memory: 141,
    cardCounts: multiCard,
    workloads: ['training', 'inference'],
    source: 'https://www.nvidia.com/en-us/data-center/h200/',
  },
  {
    id: 'atlas-300i-a2',
    name: 'Atlas 300I A2 64 GB',
    platform: 'ascend',
    memory: 64,
    cardCounts: multiCard,
    workloads: ['inference', 'development'],
    source: 'https://www.hiascend.com/developer/techArticles/20251212-1',
  },
  {
    id: 'rtx-3090',
    name: 'GeForce RTX 3090',
    platform: 'nvidia',
    memory: 24,
    cardCounts: [1, 2],
    workloads: ['inference', 'creative', 'development'],
    source:
      'https://www.nvidia.com/content/PDF/nvidia-ampere-ga-102-gpu-architecture-whitepaper-v2.pdf',
  },
  {
    id: 'rtx-a6000',
    name: 'RTX A6000',
    platform: 'nvidia',
    memory: 48,
    cardCounts: [1],
    workloads: ['inference', 'creative'],
    source:
      'https://www.nvidia.com/content/dam/en-zz/Solutions/products/workstations/nvidia-rtx-a6000-datasheet.pdf',
  },
  {
    id: 'l4',
    name: 'NVIDIA L4',
    platform: 'nvidia',
    memory: 24,
    cardCounts: [1, 2, 4],
    workloads: ['inference', 'development'],
    source:
      'https://images.nvidia.com/aem-dam/Solutions/Data-Center/l4/nvidia-ada-gpu-architecture-whitepaper-V2.02.pdf',
  },
  {
    id: 'a100',
    name: 'NVIDIA A100 SXM',
    platform: 'nvidia',
    memory: 80,
    cardCounts: multiCard,
    workloads: ['training', 'inference'],
    source: 'https://www.nvidia.com/en-us/data-center/a100/',
  },
  {
    id: 'b200',
    name: 'NVIDIA B200 SXM',
    platform: 'nvidia',
    memory: 180,
    cardCounts: multiCard,
    workloads: ['training', 'inference'],
    source: hgxSpecifications,
  },
  {
    id: 'mlu370-s4',
    name: 'Cambricon MLU370-S4',
    platform: 'cambricon',
    memory: 24,
    cardCounts: [1, 2, 4],
    workloads: ['inference', 'development'],
    source: 'https://cambricon.com/index.php?a=lists&catid=365',
  },
  {
    id: 'rtx-5060',
    name: 'GeForce RTX 5060',
    platform: 'nvidia',
    memory: 8,
    cardCounts: [1],
    workloads: ['development', 'inference'],
    source:
      'https://www.nvidia.com/en-us/geforce/graphics-cards/50-series/rtx-5060-family/',
  },
  {
    id: 'rtx-pro-6000',
    name: 'RTX PRO 6000 Blackwell',
    platform: 'nvidia',
    memory: 96,
    cardCounts: [1],
    workloads: ['training', 'creative'],
    source:
      'https://www.nvidia.com/content/dam/en-zz/Solutions/data-center/rtx-pro-6000-blackwell-workstation-edition/workstation-blackwell-rtx-pro-6000-workstation-edition-nvidia-us-3519208-web.pdf',
  },
  {
    id: 'ascend-950',
    name: 'Ascend 950',
    platform: 'ascend',
    cardCounts: [1, 4, 8],
    workloads: ['training', 'inference'],
  },
]

export const COMPUTE_HOURS = [1, 4, 8, 24]
export const COMPUTE_REGIONS = ['North China', 'East China'] as const

export function parseHourlyRateCents(input: string) {
  const normalized = input.trim().replace(',', '.')
  if (!/^(?:\d{1,5}(?:\.\d{0,2})?|\.\d{1,2})$/.test(normalized)) {
    return undefined
  }

  return Math.round(Number(normalized) * 100)
}

export function formatComputeCost(cents: number, locale: string | undefined) {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'CNY',
  }).format(cents / 100)
}
