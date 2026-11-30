import {
  BrainCircuit,
  Code2,
  Image,
  MessageCircle,
  Waypoints,
} from 'lucide-react'

import { ADDITIONAL_MODELS } from './additional-models'
import { VERTICAL_MODELS } from './vertical-models'

export const MODEL_TASKS = {
  text: {
    labelKey: 'Text generation',
    inputKey: 'Text',
    outputKey: 'Text',
    icon: MessageCircle,
  },
  reasoning: {
    labelKey: 'Reasoning',
    inputKey: 'Text',
    outputKey: 'Text',
    icon: BrainCircuit,
  },
  code: {
    labelKey: 'Code',
    inputKey: 'Text',
    outputKey: 'Text and code',
    icon: Code2,
  },
  vision: {
    labelKey: 'Vision understanding',
    inputKey: 'Image and text',
    outputKey: 'Text',
    icon: Image,
  },
  embedding: {
    labelKey: 'Embeddings',
    inputKey: 'Text',
    outputKey: 'Vector',
    icon: Waypoints,
  },
} as const

export type ModelTask = keyof typeof MODEL_TASKS

export const MODEL_DOMAINS = {
  medical: { labelKey: 'Healthcare' },
  finance: { labelKey: 'Finance' },
  legal: { labelKey: 'Legal' },
} as const

export type ModelDomain = keyof typeof MODEL_DOMAINS

export type RequestAttachment = {
  filename: string
  captionKey: string
  rows: readonly (readonly [string, string])[]
}

export type ExampleModel = {
  id: string
  name: string
  provider: string
  task: ModelTask
  domain?: ModelDomain
  descriptionKey: string
  useKey: string
  reviewKey: string
  scenarioKey: string
  promptKey: string
  resultKey: string
  attachment?: RequestAttachment
}

export const MODELS: readonly ExampleModel[] = [
  {
    id: 'deepseek-ai/DeepSeek-V3',
    name: 'DeepSeek-V3',
    provider: 'DeepSeek',
    task: 'text',
    descriptionKey:
      'Turn source material into clear summaries, drafts, and support replies.',
    useKey: 'Document summaries and support replies',
    reviewKey:
      'Verify dates, amounts, and commitments against the source material.',
    scenarioKey: 'Summarize a support ticket',
    promptKey:
      'Summarize this support ticket in three fields: issue, impact, and next step. Two clients could not download their reports after 10:00. The support team can reproduce the issue, and the file service owner has been notified.',
    resultKey:
      'Issue: Report downloads fail after 10:00.\nImpact: Two clients reported the issue. Support reproduced it.\nNext step: The file service owner should investigate the download path and share an update.',
  },
  {
    id: 'deepseek-ai/DeepSeek-R1',
    name: 'DeepSeek-R1',
    provider: 'DeepSeek',
    task: 'reasoning',
    descriptionKey:
      'Work through structured constraints and return a decision with its basis.',
    useKey: 'Planning and constraint analysis',
    reviewKey: 'Check assumptions and arithmetic before acting on a result.',
    scenarioKey: 'Choose a feasible review time',
    promptKey:
      'Find the first 30-minute slot for a joint review. Mia is available from 14:00 to 15:30. Chen is available from 14:45 to 16:00. The room is free from 15:00 to 16:00.',
    resultKey:
      'Suggested slot: 15:00–15:30.\nBasis: This interval is the overlap between both participants’ availability and the room’s availability.',
  },
  {
    id: 'Qwen/Qwen2.5-72B-Instruct',
    name: 'Qwen2.5-72B-Instruct',
    provider: 'Qwen',
    task: 'text',
    descriptionKey:
      'Extract fields from natural language and organize the result for a downstream workflow.',
    useKey: 'Field extraction and structured replies',
    reviewKey:
      'Validate the response against your schema and handle missing values.',
    scenarioKey: 'Extract meeting fields',
    promptKey:
      'Return JSON with title, start_time, and location. Source: The weekly design review starts at 10:00 in Room 3.',
    resultKey:
      '{\n  "title": "Weekly design review",\n  "start_time": "10:00",\n  "location": "Room 3"\n}',
  },
  {
    id: 'Qwen/Qwen2.5-Coder-32B-Instruct',
    name: 'Qwen2.5-Coder-32B-Instruct',
    provider: 'Qwen',
    task: 'code',
    descriptionKey:
      'Draft small functions, explain existing code, and identify edge cases.',
    useKey: 'Code drafting and explanation',
    reviewKey:
      'Verify the behavior and edge cases before integrating generated code.',
    scenarioKey: 'Write a deduplication function',
    promptKey:
      'Write a Python function that removes duplicate strings while preserving their original order.',
    resultKey:
      'def unique_in_order(items: list[str]) -> list[str]:\n    return list(dict.fromkeys(items))\n\n# Example: unique_in_order(["B", "A", "B"]) -> ["B", "A"]',
  },
  {
    id: 'Qwen/Qwen2.5-VL-72B-Instruct',
    name: 'Qwen2.5-VL-72B-Instruct',
    provider: 'Qwen',
    task: 'vision',
    descriptionKey:
      'Read visible details in images, document screenshots, and forms.',
    useKey: 'Screenshot and form understanding',
    reviewKey:
      'Cross-check unreadable, cropped, or ambiguous fields against the original.',
    scenarioKey: 'Read a device label',
    promptKey:
      'Read the device identifier and its inspection status from the image.',
    resultKey: 'Device identifier: LAB-04.\nInspection status: Inspected.',
    attachment: {
      filename: 'device-label.png',
      captionKey: 'Device label image',
      rows: [
        ['Device', 'LAB-04'],
        ['Status', 'Inspected'],
      ],
    },
  },
  {
    id: 'BAAI/bge-m3',
    name: 'BGE-M3',
    provider: 'BAAI',
    task: 'embedding',
    descriptionKey:
      'Represent text as numeric vectors for similarity matching and search.',
    useKey: 'Semantic search and RAG retrieval',
    reviewKey:
      'Use the same embedding setup for indexing and queries. Verify retrieval quality on your own corpus.',
    scenarioKey: 'Encode a knowledge-base question',
    promptKey: 'How do I export a monthly report?',
    resultKey:
      '{\n  "object": "embedding",\n  "embedding": [0.043, -0.128, 0.072],\n  "index": 0\n}',
  },
  ...ADDITIONAL_MODELS,
  ...VERTICAL_MODELS,
]

export function modelEndpoint(model: ExampleModel): string {
  return model.task === 'embedding' ? '/v1/embeddings' : '/v1/chat/completions'
}

export function makeRequestBody(model: ExampleModel, prompt: string): string {
  if (model.task === 'embedding') {
    return JSON.stringify({ model: model.id, input: prompt }, null, 2)
  }

  const content = model.attachment
    ? [
        { type: 'text', text: prompt },
        {
          type: 'image_url',
          image_url: {
            url: `https://assets.example/${model.attachment.filename}`,
          },
        },
      ]
    : prompt

  return JSON.stringify(
    { model: model.id, messages: [{ role: 'user', content }] },
    null,
    2
  )
}
