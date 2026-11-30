import type { ComputeProfileId } from './compute-market-performance'

export const ASCEND_SERVER_REFERENCES: Partial<
  Record<ComputeProfileId, { descriptionKey: string; url: string }>
> = {
  'ascend-910b': {
    descriptionKey:
      'The optional fully interconnected Atlas 800I A2 is an eight-NPU-module inference server with published system interconnect bandwidth of 392 GB/s.',
    url: 'https://e.huawei.com/cn/products/computing/ascend/atlas-800i-a2',
  },
  'ascend-910c': {
    descriptionKey:
      'Atlas 800I A3 lists 8 × 128 GB of on-chip memory and server peaks of up to 4.48 PFLOPS FP16 and 8.96 POPS INT8.',
    url: 'https://e.huawei.com/cn/products/computing/ascend/atlas-800i-a3',
  },
  'ascend-950': {
    descriptionKey:
      'Atlas 650E with 950DT lists 8 × 96 GB HBM. Its theoretical server peaks are 3.40 PFLOPS FP16/BF16, 6.43 PFLOPS mxFP8/FP8/HiF8, and 12.48 PFLOPS mxFP4.',
    url: 'https://www.hiascend.com/hardware/ai-server',
  },
}

export const COMPUTE_EFFICIENCY_KEYS = {
  'ascend-910b':
    'If the model runs but scaling stalls, measure step time and HCCL collective time separately. Confirm native Ascend operators and the card topology before raising the card count.',
  h100: 'For request serving, report first-token latency and aggregate output tokens per second together. Shorter prompts and larger batches can raise total throughput while changing the experience of each request.',
  'rtx-4090':
    'Compare seconds per completed image with the same sampler, steps, resolution, and batch size. If each image fits in 24 GB, independent workers can avoid inter-GPU traffic.',
  'mlu370-x8':
    'In video analytics, measure decoding and inference as separate stages. For training, track step time and CNCL communication, especially when one job spans both chips or several boards.',
  'ascend-910c':
    'Record tokens per second, tail latency, and communication time at the same tensor-parallel setting. Increase replicas if a model already fits within a node and request throughput is the bottleneck.',
  'rtx-5090':
    'For video generation, measure seconds per clip at the same resolution and frame count, and include peak VRAM. If there is still host offload, compare shorter segments and tiled decoding.',
  l40s: 'When rendering and transcoding share a fleet, track completed frames per second and encoder utilization separately. For cross-card jobs, include PCIe transfer time.',
  h200: 'Compare H100 and H200 at the same serving settings. A KV cache that fits in 141 GB can allow larger batches or longer context. Check tail latency before increasing concurrency.',
  'atlas-300i-a2':
    'Compare the same model on the whole 64 GB device and on the selected vNPU partition. Record p95 latency, peak memory, and requests per second at the same batch size.',
  'rtx-3090':
    'Separate cold model load, prompt processing, and output generation. With partly offloaded weights, host RAM speed and disk reads can matter more than GPU utilization.',
  'rtx-a6000':
    'On a large scene, measure peak VRAM and frame render time separately. A scene that stays resident may avoid host-memory transfers even if another GPU has faster compute.',
  l4: 'For low-latency embeddings, increase batch size only while p95 stays within the target. For video, size by concurrent streams at fixed codec and resolution.',
  a100: 'Measure samples per second before and after using MIG. If one job crosses multiple GPUs, separate data loading from gradient synchronization to explain scaling.',
  b200: 'Low precision can improve throughput when the model and operators support it. Compare output quality, latency, and tokens per second before switching precision.',
  'mlu370-s4':
    'Quantization helps when the engine uses INT8 operators end to end. Measure completed frames per second and check detection accuracy at the same image size.',
  'rtx-5060':
    'For an 8 GB card, start at batch one. If host offload appears, compare smaller models or lower resolution before increasing the batch.',
  'rtx-pro-6000':
    'Compare whole-job seconds on a scene or model that uses more than 48 GB. Measure load and device processing separately to see how much avoiding offload helps.',
  'ascend-950':
    'Size prefill and decode workers independently when using disaggregated serving. Compare first-token delay, steady-state output rate, and the cost of sharing the KV cache between workers.',
} satisfies Record<ComputeProfileId, string>

export const COMPUTE_POWER_KEYS = {
  tgp: 'Board TGP',
  tdp: 'Board TDP',
  maximum: 'Maximum board power',
  configurable: 'Configurable power ceiling',
  standard: 'Standard board TDP',
} as const

type ComputeHardware = {
  power: readonly [watts: number, kind: keyof typeof COMPUTE_POWER_KEYS]
  connection: string
  source?: string
}

export const COMPUTE_HARDWARE: Partial<
  Record<ComputeProfileId, ComputeHardware>
> = {
  h100: {
    power: [700, 'configurable'],
    connection: 'SXM · NVLink 900 GB/s',
  },
  h200: {
    power: [700, 'configurable'],
    connection: 'SXM · NVLink 900 GB/s',
  },
  'rtx-4090': {
    power: [450, 'tgp'],
    connection: 'PCIe 4.0 ×16',
    source:
      'https://www.nvidia.com/en-us/geforce/graphics-cards/40-series/rtx-4090/',
  },
  'rtx-5090': {
    power: [575, 'tgp'],
    connection: 'PCIe 5.0 ×16',
    source:
      'https://www.nvidia.com/en-us/geforce/graphics-cards/50-series/rtx-5090/',
  },
  'rtx-3090': {
    power: [350, 'tgp'],
    connection: 'PCIe 4.0 ×16 · NVLink',
    source:
      'https://www.nvidia.com/en-eu/geforce/graphics-cards/30-series/rtx-3090/',
  },
  'rtx-5060': {
    power: [145, 'tgp'],
    connection: 'PCIe 5.0',
  },
  l40s: {
    power: [350, 'maximum'],
    connection: 'PCIe 4.0 ×16',
  },
  l4: {
    power: [72, 'tdp'],
    connection: 'PCIe 4.0 ×16',
  },
  a100: {
    power: [400, 'standard'],
    connection: 'SXM · NVLink 600 GB/s',
  },
  b200: {
    power: [1000, 'configurable'],
    connection: 'SXM · NVLink 1.8 TB/s',
  },
  'rtx-a6000': {
    power: [300, 'maximum'],
    connection: 'PCIe 4.0 ×16 · NVLink 112.5 GB/s',
  },
  'rtx-pro-6000': {
    power: [600, 'maximum'],
    connection: 'PCIe 5.0 ×16',
  },
  'mlu370-x8': {
    power: [250, 'tdp'],
    connection: 'PCIe 4.0 ×16 · MLU-Link 200 GB/s',
  },
  'mlu370-s4': {
    power: [75, 'tdp'],
    connection: 'PCIe 4.0 ×16',
  },
}
