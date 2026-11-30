import type { ExampleModel } from './catalog'

export const ADDITIONAL_MODELS: readonly ExampleModel[] = [
  {
    id: 'meta-llama/Llama-3.3-70B-Instruct',
    name: 'Llama 3.3 70B Instruct',
    provider: 'Meta',
    task: 'text',
    descriptionKey: 'Draft clear multilingual answers from a short brief.',
    useKey: 'Multilingual writing and knowledge-base answers',
    reviewKey: 'Review names, product terms, and tone before publishing.',
    scenarioKey: 'Write a two-sentence customer update',
    promptKey:
      'Write a two-sentence update in English and Spanish: the export feature will be unavailable on Friday between 20:00 and 20:30 UTC. Existing files stay accessible.',
    resultKey:
      'English: Exports will be unavailable on Friday from 20:00 to 20:30 UTC. You can still access existing files.\nEspañol: La función de exportación no estará disponible el viernes de 20:00 a 20:30 UTC. Podrás seguir accediendo a los archivos existentes.',
  },
  {
    id: 'microsoft/Phi-4-mini-instruct',
    name: 'Phi-4 Mini Instruct',
    provider: 'Microsoft',
    task: 'text',
    descriptionKey:
      'Use a compact instruction model for short classification and extraction tasks.',
    useKey: 'Intent classification and short-form extraction',
    reviewKey:
      'Define the allowed labels and include a fallback for ambiguous input.',
    scenarioKey: 'Assign a support category',
    promptKey:
      'Classify the message as billing, access, export, or other. Return the label only. Message: I updated the invoice address yesterday, but the receipt still shows the old one.',
    resultKey: 'billing',
  },
  {
    id: 'mistralai/Mistral-7B-Instruct-v0.3',
    name: 'Mistral 7B Instruct v0.3',
    provider: 'Mistral AI',
    task: 'text',
    descriptionKey:
      'Build concise instructions, short rewrites, and conversational replies.',
    useKey: 'Instruction writing and concise rewriting',
    reviewKey: 'Keep mandatory actions and terms in the rewritten version.',
    scenarioKey: 'Rewrite a setup note as steps',
    promptKey:
      'Turn this note into two short steps: open Settings and select Notifications; turn on Weekly summary and save the change.',
    resultKey:
      '1. Open Settings and select Notifications.\n2. Turn on Weekly summary and save.',
  },
  {
    id: 'Qwen/Qwen3-32B',
    name: 'Qwen3-32B',
    provider: 'Qwen',
    task: 'reasoning',
    descriptionKey:
      'Handle multi-step questions with a model that supports thinking and non-thinking modes.',
    useKey: 'Option comparison and multi-step decisions',
    reviewKey:
      'Set the reasoning mode in the serving configuration when supported.',
    scenarioKey: 'Choose a delivery option under constraints',
    promptKey:
      'A package must arrive by 18:00 today with a budget of 80. Courier A arrives today at 17:30 and costs 75. B arrives tomorrow and costs 55. C arrives today at 16:30 and costs 95. Which option meets both conditions?',
    resultKey:
      'Choose A. It arrives 30 minutes before the deadline and is 5 below budget.',
  },
  {
    id: 'deepseek-ai/DeepSeek-R1-Distill-Qwen-32B',
    name: 'DeepSeek-R1-Distill-Qwen-32B',
    provider: 'DeepSeek',
    task: 'reasoning',
    descriptionKey:
      'Use a distilled reasoning model for bounded quantitative and logic problems.',
    useKey: 'Quantitative reasoning and logic puzzles',
    reviewKey: 'Check units and rounding for calculations.',
    scenarioKey: 'Find the minimum number of batches',
    promptKey:
      'A batch holds at most 24 items. We have 113 items. How many batches are needed, and how many items go into the last batch when earlier batches are full?',
    resultKey:
      'Five batches are required. Four full batches hold 96 items, so the last holds 17.',
  },
  {
    id: 'Qwen/Qwen3-Coder-30B-A3B-Instruct',
    name: 'Qwen3-Coder-30B-A3B-Instruct',
    provider: 'Qwen',
    task: 'code',
    descriptionKey:
      'Work with code across functions, documentation, and repository conventions.',
    useKey: 'Code refactoring and repository assistance',
    reviewKey:
      'Check how proposed changes interact with the rest of the repository.',
    scenarioKey: 'Refactor an array lookup',
    promptKey:
      'Write TypeScript that turns a readonly array of { id: string; title: string } into a Map keyed by id. If an ID is repeated, keep the first entry.',
    resultKey:
      'type Entry = { id: string; title: string }\n\nfunction byId(items: readonly Entry[]): Map<string, Entry> {\n  const entries = new Map<string, Entry>()\n  for (const item of items) {\n    if (!entries.has(item.id)) entries.set(item.id, item)\n  }\n  return entries\n}',
  },
  {
    id: 'deepseek-ai/DeepSeek-Coder-V2-Lite-Instruct',
    name: 'DeepSeek-Coder-V2-Lite-Instruct',
    provider: 'DeepSeek',
    task: 'code',
    descriptionKey:
      'Explain existing code and propose focused changes to short functions.',
    useKey: 'Code explanation and targeted bug fixes',
    reviewKey: 'Confirm the expected behavior for empty or missing input.',
    scenarioKey: 'Handle an empty input list',
    promptKey:
      'Correct this Python function so it returns None for an empty list: def average(values): return sum(values) / len(values)',
    resultKey:
      'def average(values):\n    if not values:\n        return None\n    return sum(values) / len(values)',
  },
  {
    id: 'google/gemma-3-27b-it',
    name: 'Gemma 3 27B IT',
    provider: 'Google',
    task: 'vision',
    attachment: {
      filename: 'repair-ticket.png',
      captionKey: 'Repair ticket image',
      rows: [
        ['Ticket', 'R-208'],
        ['Status', 'Awaiting inspection'],
      ],
    },
    descriptionKey:
      'Answer questions about visible information in an image alongside a text instruction.',
    useKey: 'Image question answering and visual records',
    reviewKey:
      'Verify identifiers and avoid filling in missing parts of the image.',
    scenarioKey: 'Extract a repair ticket status',
    promptKey:
      'From the repair ticket image, return the ticket ID and its status.',
    resultKey: 'Ticket ID: R-208.\nStatus: Awaiting inspection.',
  },
  {
    id: 'mistralai/Mistral-Small-3.1-24B-Instruct-2503',
    name: 'Mistral Small 3.1 24B',
    provider: 'Mistral AI',
    task: 'vision',
    attachment: {
      filename: 'quarterly-bookings.png',
      captionKey: 'Quarterly bookings graphic',
      rows: [
        ['Q1', '24'],
        ['Q2', '38'],
        ['Q3', '31'],
      ],
    },
    descriptionKey: 'Read text and simple data from supplied visual materials.',
    useKey: 'Visual summaries and chart interpretation',
    reviewKey: 'Cross-check values and units in chart axes and labels.',
    scenarioKey: 'Identify the strongest quarter',
    promptKey:
      'Read the quarterly bookings graphic. Which quarter has the highest number of bookings and what is its value?',
    resultKey: 'Q2 has the highest number of bookings: 38.',
  },
  {
    id: 'Qwen/Qwen3-Embedding-4B',
    name: 'Qwen3-Embedding-4B',
    provider: 'Qwen',
    task: 'embedding',
    descriptionKey:
      'Encode retrieval queries where a task instruction can clarify the desired match.',
    useKey: 'Instruction-aware retrieval and similarity ranking',
    reviewKey:
      'Keep the query instruction consistent for the intended retrieval task.',
    scenarioKey: 'Encode a policy search query',
    promptKey:
      'Instruct: Find relevant company travel policy sections.\nQuery: Can I claim a taxi from the airport?',
    resultKey:
      '{\n  "object": "embedding",\n  "embedding": [-0.052, 0.091, 0.016],\n  "index": 0\n}',
  },
  {
    id: 'intfloat/multilingual-e5-large',
    name: 'Multilingual E5 Large',
    provider: 'intfloat',
    task: 'embedding',
    descriptionKey:
      'Map multilingual text into a shared vector space for semantic retrieval.',
    useKey: 'Cross-language search and document matching',
    reviewKey:
      'Preserve the query and passage prefixes described in the model card.',
    scenarioKey: 'Encode a cross-language help query',
    promptKey: 'query: ¿Cómo puedo actualizar mi dirección de facturación?',
    resultKey:
      '{\n  "object": "embedding",\n  "embedding": [0.038, 0.067, -0.024],\n  "index": 0\n}',
  },
]
