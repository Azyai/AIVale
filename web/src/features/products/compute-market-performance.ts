import { formatNumber } from '@/lib/format'

export const COMPUTE_CATEGORY_KEYS = {
  dc: 'Data center GPU',
  desk: 'Desktop GPU',
  work: 'Workstation GPU',
  ai: 'AI training and inference accelerator',
  infer: 'AI inference accelerator',
} as const

export const COMPUTE_METRIC_KEYS = {
  bandwidth: 'Memory bandwidth',
  fp32: 'Peak FP32 compute',
  fp32Shader: 'Peak FP32 shader compute',
  bf16Dense: 'BF16 Tensor peak (dense)',
  bf16Sparse: 'BF16 Tensor peak (sparse)',
  fp16: 'Peak FP16 compute',
  int8: 'Peak INT8 integer compute',
  bus: 'Memory bus width',
  rayTracing: 'Ray tracing core performance',
  cores: 'AI cores',
  maximumBandwidth: 'Maximum memory bandwidth',
} as const

export type ComputeMetric = {
  kind: keyof typeof COMPUTE_METRIC_KEYS
  value: number
  unit: 'GB/s' | 'TB/s' | 'TFLOPS' | 'PFLOPS' | 'TOPS' | 'bit' | 'count'
}

export function formatComputeMetric(
  metric: ComputeMetric,
  locale: string | undefined
) {
  const value = formatNumber(metric.value, locale)
  return metric.unit === 'count' ? value : `${value} ${metric.unit}`
}

type ComputeProfile = {
  category: keyof typeof COMPUTE_CATEGORY_KEYS
  architecture: string
  memoryType?: string
  metrics: readonly ComputeMetric[]
  summaryKey: string
  workloadKey: string
  sizingKey: string
  considerationKey: string
  doc?: string
}

const profiles = {
  'ascend-910b': {
    category: 'ai',
    architecture: 'Atlas A2',
    metrics: [],
    summaryKey: 'Adapt training jobs to the Ascend stack.',
    workloadKey:
      'Check operator support in a PyTorch project, then try adapter tuning or batch inference on a language model with Ascend support.',
    sizingKey:
      'Begin with one device to validate drivers, CANN and torch_npu. Expand to four or eight after measuring training memory and HCCL communication.',
    considerationKey:
      'Confirm the board variant, memory per device and topology before sizing a multi-card job.',
    doc: 'https://www.hiascend.com/developer/ascendhub/detail/3b0ca76864884546acd07845f6153ee6',
  },
  h100: {
    category: 'dc',
    architecture: 'Hopper',
    memoryType: 'HBM3',
    metrics: [
      {
        kind: 'bandwidth',
        value: 3.35,
        unit: 'TB/s',
      },
      {
        kind: 'bf16Sparse',
        value: 1979,
        unit: 'TFLOPS',
      },
      {
        kind: 'fp32',
        value: 67,
        unit: 'TFLOPS',
      },
    ],
    summaryKey: 'Mixed-precision LLM training and serving.',
    workloadKey:
      'Use BF16 for fine-tuning. For serving, compare time to first token and generation speed on your actual prompt lengths and concurrency.',
    sizingKey:
      'Start with 80 GB per device and budget for parameters, activations and optimizer state. Plan four or eight NVLink-connected GPUs when the job needs model sharding.',
    considerationKey:
      'The BF16 peak assumes hardware sparsity. Use representative runs to size dense training and production inference.',
  },
  'rtx-4090': {
    category: 'desk',
    architecture: 'Ada Lovelace',
    memoryType: 'GDDR6X',
    metrics: [
      {
        kind: 'bandwidth',
        value: 1008,
        unit: 'GB/s',
      },
      {
        kind: 'fp32Shader',
        value: 82.6,
        unit: 'TFLOPS',
      },
    ],
    summaryKey: 'High-resolution image workflows on a single GPU.',
    workloadKey:
      'Generate SDXL drafts, upscale selected images or try a LoRA for a consistent visual style.',
    sizingKey:
      'Start with one 24 GB card. Run independent render queues on separate GPUs when output volume grows.',
    considerationKey:
      'Multiple GPUs require work partitioning. For a single large graph, lower resolution or choose a larger-memory device.',
  },
  'mlu370-x8': {
    category: 'ai',
    architecture: 'MLUarch03',
    memoryType: 'LPDDR5',
    metrics: [
      {
        kind: 'bandwidth',
        value: 614.4,
        unit: 'GB/s',
      },
      {
        kind: 'fp16',
        value: 96,
        unit: 'TFLOPS',
      },
      {
        kind: 'int8',
        value: 256,
        unit: 'TOPS',
      },
    ],
    summaryKey: 'Cambricon training and inference pipelines.',
    workloadKey:
      'Pilot YOLOv5 fine-tuning with Cambricon PyTorch, or evaluate vision inference with a MagicMind engine.',
    sizingKey:
      'Validate the two-chip board on one card first. For distributed jobs, check MLU-Link and CNCL before increasing card count.',
    considerationKey:
      '48 GB is total board memory. Confirm per-chip memory limits and the exact NeuWare version required by your operators.',
  },
  'ascend-910c': {
    category: 'ai',
    architecture: 'Atlas A3',
    metrics: [],
    summaryKey: 'Multi-device Ascend training and inference planning.',
    workloadKey:
      'Assess an Ascend-adapted language model with distributed fine-tuning or tensor-parallel serving.',
    sizingKey:
      'Validate one node with the target sequence length and batch size. Size higher card counts using the measured memory per rank and collective communication.',
    considerationKey:
      'Confirm the actual Atlas server, per-device memory and communication fabric. Recheck image and operator compatibility for that variant.',
    doc: 'https://www.hiascend.com/en-sg/document/detail/en/CANNCommunityEdition/910/index/index.html',
  },
  'rtx-5090': {
    category: 'desk',
    architecture: 'Blackwell',
    memoryType: 'GDDR7',
    metrics: [
      {
        kind: 'bandwidth',
        value: 1792,
        unit: 'GB/s',
      },
      {
        kind: 'fp32Shader',
        value: 104.8,
        unit: 'TFLOPS',
      },
    ],
    summaryKey: 'Memory-intensive image and video workflows.',
    workloadKey:
      'Try a ComfyUI image-to-video graph or a larger diffusion workflow with extra conditioning and upscaling passes.',
    sizingKey:
      'Use one 32 GB card to profile the full graph at the intended frame count and resolution. Split independent clips across cards when needed.',
    considerationKey:
      'Check that the CUDA stack and custom operators support Blackwell. Longer videos can still need tiled processing or offloading.',
  },
  l40s: {
    category: 'dc',
    architecture: 'Ada Lovelace',
    memoryType: 'GDDR6 ECC',
    metrics: [
      {
        kind: 'bandwidth',
        value: 864,
        unit: 'GB/s',
      },
      {
        kind: 'fp32',
        value: 91.6,
        unit: 'TFLOPS',
      },
    ],
    summaryKey: 'A shared queue for rendering, inference and video.',
    workloadKey:
      'Combine 3D rendering, short video processing or quantized language model inference on data center hardware.',
    sizingKey:
      'Use the 48 GB board to measure peak memory. For throughput, compare independent workers before partitioning a single workload.',
    considerationKey:
      'L40S connects through PCIe and has no NVLink. Measure inter-GPU transfers if a single job spans cards.',
  },
  h200: {
    category: 'dc',
    architecture: 'Hopper',
    memoryType: 'HBM3e',
    metrics: [
      {
        kind: 'bandwidth',
        value: 4.8,
        unit: 'TB/s',
      },
      {
        kind: 'bf16Sparse',
        value: 1979,
        unit: 'TFLOPS',
      },
      {
        kind: 'fp32',
        value: 67,
        unit: 'TFLOPS',
      },
    ],
    summaryKey: 'More memory for long prompts and larger batches.',
    workloadKey:
      'Profile long-document question answering or batch generation. Track the KV cache alongside weights as context length and parallel requests increase.',
    sizingKey:
      'Start with one 141 GB device and the actual maximum context. Test two or more devices if weight and cache placement still require sharding.',
    considerationKey:
      'H200 and H100 SXM have the same listed BF16 sparse peak. The H200 advantage to investigate is memory capacity and bandwidth.',
  },
  'atlas-300i-a2': {
    category: 'infer',
    architecture: 'Atlas A2',
    metrics: [
      {
        kind: 'cores',
        value: 20,
        unit: 'count',
      },
    ],
    summaryKey: 'Ascend inference with a 64 GB variant.',
    workloadKey:
      'Validate a supported model for batch image classification or language model serving. Check how CANN conversion or the serving engine handles operators.',
    sizingKey:
      "Measure a whole device first. When considering vNPU partitioning, match the selected template's memory and AI-core slice to each workload.",
    considerationKey:
      'The published 32 GB and 64 GB variants have different memory ceilings. AI core count is an inventory specification, not a throughput measurement.',
  },
  'rtx-3090': {
    category: 'desk',
    architecture: 'Ampere',
    memoryType: 'GDDR6X',
    metrics: [
      {
        kind: 'bandwidth',
        value: 936,
        unit: 'GB/s',
      },
      {
        kind: 'fp32Shader',
        value: 35.6,
        unit: 'TFLOPS',
      },
    ],
    summaryKey: '24 GB for image creation and CUDA prototyping.',
    workloadKey:
      'Prototype an image generation pipeline, test a quantized assistant, or debug a custom PyTorch training loop.',
    sizingKey:
      'On a single card, begin with a small batch and watch memory growth as you add resolution, adapters or longer prompts.',
    considerationKey:
      'Long videos, higher-resolution batches and full-parameter training often need tighter memory settings or a larger device.',
  },
  'rtx-a6000': {
    category: 'work',
    architecture: 'Ampere',
    memoryType: 'GDDR6 ECC',
    metrics: [
      {
        kind: 'bandwidth',
        value: 768,
        unit: 'GB/s',
      },
      {
        kind: 'fp32',
        value: 38.7,
        unit: 'TFLOPS',
      },
    ],
    summaryKey: 'Single-workstation memory for large creative assets.',
    workloadKey:
      'Keep larger textures or geometry resident during 3D rendering, or batch-run diffusion with more intermediate tensors than a 24 GB board can hold.',
    sizingKey:
      'Measure the highest-memory scene or graph on one 48 GB card. Preserve headroom for render buffers and background applications.',
    considerationKey:
      'For a new model, verify generation speed on actual media sizes. More workspace memory does not establish faster rendering.',
  },
  l4: {
    category: 'dc',
    architecture: 'Ada Lovelace',
    memoryType: 'GDDR6 ECC',
    metrics: [
      {
        kind: 'bandwidth',
        value: 300,
        unit: 'GB/s',
      },
      {
        kind: 'bf16Dense',
        value: 121,
        unit: 'TFLOPS',
      },
      {
        kind: 'fp32',
        value: 30.3,
        unit: 'TFLOPS',
      },
    ],
    summaryKey: 'Compact inference and video processing.',
    workloadKey:
      'Evaluate embedding generation, computer vision inference or video transcoding in an independent pipeline.',
    sizingKey:
      'Start with 24 GB per card and measure batch size against the latency target. Scale with independent replicas when jobs fit on one GPU.',
    considerationKey:
      'Bigger context windows and concurrent diffusion runs can consume memory quickly. Size against peak live memory.',
  },
  a100: {
    category: 'dc',
    architecture: 'Ampere',
    memoryType: 'HBM2e',
    metrics: [
      {
        kind: 'bandwidth',
        value: 2039,
        unit: 'GB/s',
      },
      {
        kind: 'bf16Dense',
        value: 312,
        unit: 'TFLOPS',
      },
      {
        kind: 'fp32',
        value: 19.5,
        unit: 'TFLOPS',
      },
    ],
    summaryKey: 'A familiar 80 GB platform for established CUDA jobs.',
    workloadKey:
      'Reproduce an existing BF16 PyTorch job, batch-run a vision encoder, or fine-tune a language model supported by the software stack.',
    sizingKey:
      'Use the 80 GB SXM profile for planning. Confirm NVLink topology when using several devices, or size a separate MIG profile for isolated smaller jobs.',
    considerationKey:
      'PCIe and SXM have different bandwidth and form factors. Confirm SXM when using these figures for planning.',
  },
  b200: {
    category: 'dc',
    architecture: 'Blackwell',
    memoryType: 'HBM3e',
    metrics: [
      {
        kind: 'maximumBandwidth',
        value: 8,
        unit: 'TB/s',
      },
      {
        kind: 'bf16Sparse',
        value: 4.5,
        unit: 'PFLOPS',
      },
    ],
    summaryKey: 'Large-model and high-concurrency workloads.',
    workloadKey:
      'Evaluate distributed model training or throughput-focused LLM serving with long context and continuous batching.',
    sizingKey:
      'Budget memory per 180 GB device. For one model across several cards, size both model parallelism and the NVLink or node-level network links.',
    considerationKey:
      'BF16 peak is the per-GPU equivalent of the published eight-GPU sparse specification. Verify throughput with the intended precision and scheduler.',
    doc: 'https://www.nvidia.com/en-au/data-center/hgx/',
  },
  'mlu370-s4': {
    category: 'infer',
    architecture: 'MLUarch03',
    memoryType: 'LPDDR5',
    metrics: [
      {
        kind: 'bandwidth',
        value: 307.2,
        unit: 'GB/s',
      },
      {
        kind: 'int8',
        value: 192,
        unit: 'TOPS',
      },
    ],
    summaryKey: 'High-density inference on the Cambricon stack.',
    workloadKey:
      'Evaluate quantized object detection or batched classification with MagicMind after checking model conversion and output accuracy.',
    sizingKey:
      'Size a single 24 GB worker with the actual frame size and concurrent streams. Replicate the worker when the inference task is independent.',
    considerationKey:
      'The manufacturer publishes a joint S4 and S8 peak. Check the specific board and verify INT8 accuracy on representative inputs.',
  },
  'rtx-5060': {
    category: 'desk',
    architecture: 'Blackwell',
    memoryType: 'GDDR7',
    metrics: [
      {
        kind: 'bus',
        value: 128,
        unit: 'bit',
      },
      {
        kind: 'rayTracing',
        value: 58,
        unit: 'TFLOPS',
      },
    ],
    summaryKey: 'Small CUDA prototypes and lightweight inference.',
    workloadKey:
      'Use it for a small vision model, CUDA or PyTorch development, or image generation with a compact pipeline and lower resolution.',
    sizingKey:
      'Start with one 8 GB card and a batch size of one. Monitor model load and the largest intermediate activation before increasing workload size.',
    considerationKey:
      'Large unquantized models, long contexts or full-size video generation are likely to need more memory.',
  },
  'rtx-pro-6000': {
    category: 'work',
    architecture: 'Blackwell',
    memoryType: 'GDDR7 ECC',
    metrics: [
      {
        kind: 'bandwidth',
        value: 1792,
        unit: 'GB/s',
      },
      {
        kind: 'fp32',
        value: 126,
        unit: 'TFLOPS',
      },
    ],
    summaryKey: '96 GB for demanding single-card workflows.',
    workloadKey:
      'Run a complex diffusion graph or render a large scene. Evaluate adapter tuning on a larger model when its working set fits one card.',
    sizingKey:
      'Plan around 96 GB on the Workstation Edition. Include resolver, decoder or trainer workspace in the memory budget alongside model weights.',
    considerationKey:
      'Confirm the exact edition and its power and cooling needs when a long-running workstation job will occupy the full board.',
  },
  'ascend-950': {
    category: 'ai',
    architecture: 'Ascend 950',
    metrics: [],
    summaryKey: 'Variant-aware planning for Ascend 950 clusters.',
    workloadKey:
      'For large-scale language model serving, evaluate prefill and decode separately. Huawei describes 950PR and 950DT roles in an Atlas 850 and 850E deployment.',
    sizingKey:
      'Start with target context, concurrency and output speed. Confirm the cluster variant, per-device memory and interconnect before estimating card and node counts.',
    considerationKey:
      '950PR and 950DT are distinct configurations. Validate model support and peak specifications against the proposed hardware.',
    doc: 'https://www.hiascend.com/activities/dynamic-news/20260918-2',
  },
} satisfies Record<string, ComputeProfile>

export type ComputeProfileId = keyof typeof profiles

export const COMPUTE_PROFILES: Record<ComputeProfileId, ComputeProfile> =
  profiles
