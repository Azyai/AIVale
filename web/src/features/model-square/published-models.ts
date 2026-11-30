import { VERTICAL_MODEL_SPECS } from './vertical-models'

export type PublishedModel = {
  parameters: string
  active?: string
  context: string
  contextKey?: string
  inputLimit?: boolean
  outputLimit?: string
  inputKey?: string
  outputKey?: string
  dimensions?: string
  license: string
  licenseHref?: string
  specHref?: string
  guidanceKey: string
}

export const PUBLISHED_MODELS: Record<string, PublishedModel> = {
  'deepseek-ai/DeepSeek-V3': {
    parameters: '671B',
    context: '128K',
    license: 'DeepSeek License Agreement',
    active: '37B',
    licenseHref:
      'https://huggingface.co/deepseek-ai/DeepSeek-V3/blob/main/LICENSE-MODEL',
    guidanceKey:
      'For self-hosting, budget for the full weight set. The main model has 671B parameters. The publisher distributes a separate 14B multi-token prediction module.',
  },
  'deepseek-ai/DeepSeek-R1': {
    parameters: '671B',
    context: '128K',
    license: 'MIT',
    active: '37B',
    guidanceKey:
      'Put the task and constraints in the user message, as recommended by DeepSeek. Reserve enough output budget for reasoning and the final answer.',
  },
  'Qwen/Qwen2.5-72B-Instruct': {
    parameters: '72.7B',
    context: '131,072',
    license: 'Qwen License Agreement',
    contextKey:
      '32,768 in the default configuration. Longer context requires YaRN in a compatible runtime.',
    outputLimit: '8,192',
    licenseHref:
      'https://huggingface.co/Qwen/Qwen2.5-72B-Instruct/blob/main/LICENSE',
    guidanceKey:
      'Use the published chat template and specify field names or a JSON schema when extracting structured information.',
  },
  'Qwen/Qwen2.5-Coder-32B-Instruct': {
    parameters: '32.5B',
    context: '131,072',
    license: 'Apache 2.0',
    contextKey:
      '32,768 in the default configuration. Longer context requires YaRN in a compatible runtime.',
    guidanceKey:
      'Include the language, existing function signature, and expected inputs and outputs so suggestions fit the surrounding code.',
  },
  'Qwen/Qwen2.5-VL-72B-Instruct': {
    parameters: '72B',
    context: '32,768',
    license: 'Qwen License Agreement',
    contextKey:
      'Published configuration. The model card cautions against YaRN for spatial or temporal localization.',
    inputKey: 'Image, video, and text',
    licenseHref:
      'https://huggingface.co/Qwen/Qwen2.5-VL-72B-Instruct/blob/main/LICENSE',
    guidanceKey:
      'Include a sharp image or relevant video frames and name the fields to extract. Set image resolution limits to suit the workload.',
  },
  'BAAI/bge-m3': {
    parameters: '569M',
    context: '8,192',
    license: 'MIT',
    inputLimit: true,
    dimensions: '1,024',
    specHref: 'https://bge-model.com/bge/bge_m3.html',
    guidanceKey:
      'Select dense, sparse, or multi-vector retrieval based on the index. The request example below illustrates the dense vector response.',
  },
  'meta-llama/Llama-3.3-70B-Instruct': {
    parameters: '70B',
    context: '128K',
    license: 'Llama 3.3 Community License Agreement',
    outputKey: 'Text and code',
    licenseHref:
      'https://github.com/meta-llama/llama-models/blob/main/models/llama3_3/LICENSE',
    guidanceKey:
      'Choose a language from the model card’s supported list. Access to the publisher’s checkpoint requires accepting its terms.',
  },
  'microsoft/Phi-4-mini-instruct': {
    parameters: '3.8B',
    context: '128K',
    license: 'MIT',
    guidanceKey:
      'Use the published chat format. Keep the label list short and specify the fallback label for an uncertain classification.',
  },
  'mistralai/Mistral-7B-Instruct-v0.3': {
    parameters: '7B',
    context: '32,768',
    license: 'Apache 2.0',
    specHref:
      'https://huggingface.co/mistralai/Mistral-7B-Instruct-v0.3/blob/main/config.json',
    guidanceKey:
      'Use the v3 tokenizer and instruction template. When rewriting procedures, ask for one action per step.',
  },
  'Qwen/Qwen3-32B': {
    parameters: '32.8B',
    context: '131,072',
    license: 'Apache 2.0',
    contextKey:
      '32,768 natively. Longer context requires YaRN in a compatible runtime.',
    guidanceKey:
      'Choose thinking mode for multi-step constraints. The publisher recommends keeping native settings for shorter requests.',
  },
  'deepseek-ai/DeepSeek-R1-Distill-Qwen-32B': {
    parameters: '32B',
    context: '131,072',
    license: 'MIT',
    contextKey:
      'Checkpoint position setting. DeepSeek’s vLLM example sets a 32,768-token serving limit.',
    specHref:
      'https://huggingface.co/deepseek-ai/DeepSeek-R1-Distill-Qwen-32B/blob/main/config.json',
    guidanceKey:
      'Use the tokenizer bundled with this distilled checkpoint. See the model card for the Apache 2.0 base model attribution.',
  },
  'Qwen/Qwen3-Coder-30B-A3B-Instruct': {
    parameters: '30.5B',
    context: '262,144',
    license: 'Apache 2.0',
    active: '3.3B',
    guidanceKey:
      'Provide only the relevant modules and their conventions. This release uses non-thinking mode, and shorter contexts can reduce serving memory.',
  },
  'deepseek-ai/DeepSeek-Coder-V2-Lite-Instruct': {
    parameters: '16B',
    context: '128K',
    license: 'DeepSeek License Agreement',
    active: '2.4B',
    licenseHref:
      'https://github.com/deepseek-ai/DeepSeek-Coder-V2/blob/main/LICENSE-MODEL',
    guidanceKey:
      'Send the smallest relevant function and describe the expected behavior. Use the Lite Instruct checkpoint for instruction-based edits.',
  },
  'google/gemma-3-27b-it': {
    parameters: '27B',
    context: '128K',
    license: 'Gemma Terms of Use',
    inputLimit: true,
    outputLimit: '8,192',
    licenseHref: 'https://ai.google.dev/gemma/terms',
    guidanceKey:
      'Pair images with precise questions about visible information. The model card documents image preprocessing and access terms.',
  },
  'mistralai/Mistral-Small-3.1-24B-Instruct-2503': {
    parameters: '24B',
    context: '128K',
    license: 'Apache 2.0',
    guidanceKey:
      'Provide legible chart labels and ask for the value together with its unit or category. Compare the result against the original graphic.',
  },
  'Qwen/Qwen3-Embedding-4B': {
    parameters: '4B',
    context: '32K',
    license: 'Apache 2.0',
    inputLimit: true,
    dimensions: '32–2,560',
    guidanceKey:
      'Set the same output dimension in the encoder and vector index. For query retrieval, use a short task-specific instruction.',
  },
  'intfloat/multilingual-e5-large': {
    parameters: '560M',
    context: '512',
    license: 'MIT',
    inputLimit: true,
    dimensions: '1,024',
    specHref: 'https://aclanthology.org/2025.acl-long.982.pdf',
    guidanceKey:
      'Use query: for search inputs and passage: for indexed documents, including non-English text. Split long material before encoding.',
  },
  ...VERTICAL_MODEL_SPECS,
}
