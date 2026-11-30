import type { ComputeProfileId } from './compute-market-performance'

type DeploymentStep = {
  titleKey: string
  bodyKey: string
}

type AscendDeployment = {
  scopeKey: string
  hdk?: string
  image?: string
  examples: readonly { name: string; recipeKey: string; url: string }[]
}

type AscendProfileId = Extract<
  ComputeProfileId,
  'ascend-910b' | 'ascend-910c' | 'atlas-300i-a2' | 'ascend-950'
>

export const ASCEND_DEPLOYMENTS: Record<AscendProfileId, AscendDeployment> = {
  'ascend-910b': {
    scopeKey:
      'Match the installed 910B device to an Atlas A2 configuration. These references apply to the stated hardware and software profiles.',
    hdk: '26.2.RC1',
    image: 'quay.io/ascend/vllm-ascend:v0.30.0',
    examples: [
      {
        name: 'Qwen3-0.6B',
        recipeKey: 'Single-device validation in the official quick start.',
        url: 'https://docs.vllm.ai/projects/ascend/en/v0.30.0/getting_started/quick_start.html',
      },
      {
        name: 'Qwen3-32B-W8A8',
        recipeKey: 'W8A8 inference with TP4 in the A2 and A3 tutorial.',
        url: 'https://docs.vllm.ai/projects/ascend/en/v0.30.0/tutorials/models/Qwen3-Dense.html',
      },
    ],
  },
  'ascend-910c': {
    scopeKey:
      'Confirm that the host is an Atlas A3 product with the matching Ascend910_93xx hardware identifier. Follow the A3 device mapping in the guide.',
    hdk: '26.2.RC1',
    image: 'quay.io/ascend/vllm-ascend:v0.30.0-a3',
    examples: [
      {
        name: 'Qwen3-0.6B',
        recipeKey: 'Single-device validation in the official quick start.',
        url: 'https://docs.vllm.ai/projects/ascend/en/v0.30.0/getting_started/quick_start.html',
      },
      {
        name: 'Qwen3-32B-W8A8',
        recipeKey: 'W8A8 inference with TP4 in the A2 and A3 tutorial.',
        url: 'https://docs.vllm.ai/projects/ascend/en/v0.30.0/tutorials/models/Qwen3-Dense.html',
      },
      {
        name: 'DeepSeek-V4-Pro · W4A8 + MTP',
        recipeKey:
          "Huawei's documented deployment uses two Atlas 800I A3 servers.",
        url: 'https://www.hiascend.com/developer/techArticles/20260629-1',
      },
    ],
  },
  'atlas-300i-a2': {
    scopeKey:
      "Use the Atlas 300I A2 route in Huawei's deployment guide. The required card count and runtime are tied to the selected model recipe.",
    examples: [
      {
        name: 'Qwen3.5-27B · W8A8',
        recipeKey: 'Atlas 300I A2 multi-card recipe from Huawei.',
        url: 'https://www.hiascend.com/developer/techArticles/20260629-1',
      },
      {
        name: 'DeepSeek-V4-Flash · W8A8 + MTP',
        recipeKey:
          'Use the exact multi-card profile and operator versions in the Huawei recipe.',
        url: 'https://www.hiascend.com/developer/techArticles/20260629-1',
      },
      {
        name: 'MiniMax-M2.5 · W8A8 QuaRot',
        recipeKey:
          'The published recipe specifies multiple Atlas 300I A2 cards and the QuaRot quantized weights.',
        url: 'https://www.hiascend.com/developer/techArticles/20260629-1',
      },
    ],
  },
  'ascend-950': {
    scopeKey:
      'The stack below is pinned to the 950DT quick start on Atlas 850E or Atlas 650E. For 950PR, select the matching model, image, and dependencies from its own compatibility entry.',
    hdk: '25.6.RC3.1',
    image: 'quay.io/ascend/vllm-ascend:v0.30.0-a5',
    examples: [
      {
        name: 'Qwen3-0.6B',
        recipeKey: 'Single-device validation in the official quick start.',
        url: 'https://docs.vllm.ai/projects/ascend/en/v0.30.0/getting_started/quick_start.html',
      },
      {
        name: 'Qwen3.6-35B-A3B',
        recipeKey:
          'Follow the 950DT branch in the Qwen3.6 recipe and confirm the exact weight format.',
        url: 'https://docs.vllm.ai/projects/ascend/en/v0.30.0/tutorials/models/Qwen3.6-35B-A3B.html',
      },
      {
        name: 'DeepSeek-V4-Flash',
        recipeKey:
          'The v0.30.0 support matrix lists 950DT. Confirm the per-model tensor parallel and quantization recipe.',
        url: 'https://docs.vllm.ai/projects/ascend/en/v0.30.0/user_guide/support_matrix/supported_models.html',
      },
    ],
  },
}

export const ASCEND_DEPLOYMENT_STEPS: readonly DeploymentStep[] = [
  {
    titleKey: 'Identify the physical device',
    bodyKey:
      'On a supported Linux host, match the firmware and driver to the device. Run npu-smi info to confirm device count and Health OK before preparing the container.',
  },
  {
    titleKey: 'Match the runtime stack',
    bodyKey:
      'Choose the board-specific image or pair CANN Toolkit, the matching Ops package, and the required NNAL version. Use matching PyTorch and torch_npu for training. For inference, choose either vLLM Ascend or the matching MindIE release and model recipe.',
  },
  {
    titleKey: 'Prepare model weights and device mapping',
    bodyKey:
      'Prepare the exact weight revision and precision listed in the recipe. Mount the weights read-only and map the intended NPU IDs into the container. Set tensor parallelism, maximum context and batch limits from the same recipe.',
  },
  {
    titleKey: 'Validate locally and size up',
    bodyKey:
      'Check model registration and one nonempty response before increasing concurrency. Record peak memory, first-token latency, output rate, and errors at fixed input and output lengths.',
  },
]

export const ASCEND_INSTALLATION =
  'https://docs.vllm.ai/projects/ascend/en/v0.30.0/getting_started/installation.html'
export const ASCEND_MODEL_MATRIX =
  'https://docs.vllm.ai/projects/ascend/en/v0.30.0/user_guide/support_matrix/supported_models.html'
export const HUAWEI_DEPLOYMENT =
  'https://www.hiascend.com/developer/techArticles/20260629-1'

export const STRATA_DEPLOYMENT_STEPS: readonly DeploymentStep[] = [
  {
    titleKey: 'Set up one RTX 3090',
    bodyKey:
      'Use the Windows or Linux installer from the Strata project. Confirm the 24 GB GPU is detected by the NVIDIA driver before loading a model.',
  },
  {
    titleKey: 'Choose weights and context',
    bodyKey:
      'Use strata launch and pick a documented model pack. The pinned model guide lists about 54.8 GB of weights for IQ3_S. Plan with host RAM plus VRAM and leave room for the OS and KV cache.',
  },
  {
    titleKey: 'Use the local service',
    bodyKey:
      "Open Strata's local chat or run strata connect for the documented client setup. Measure prompt processing and output generation separately with the same quantization and context.",
  },
]

export const STRATA_PROJECT = 'https://github.com/Niko1221/Strata'
export const STRATA_MODEL_GUIDE =
  'https://github.com/Niko1221/Strata/blob/4560d03793482ef367294cfbd86a4df8d5679e72/docs/MODELS.md#pick-by-memory'
export const STRATA_BENCHMARK =
  'https://github.com/q8atnight/strata-dual-3090/blob/518667fb1f68da5efd113d42c0ed6f33d48af8eb/dual3090/README.md#numbers'

export function getAscendDeployment(
  id: ComputeProfileId
): AscendDeployment | undefined {
  if (id in ASCEND_DEPLOYMENTS) return ASCEND_DEPLOYMENTS[id as AscendProfileId]
}
