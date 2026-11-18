/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

// Capability directions describe application areas rather than individual model assets.
export const MODEL_LIBRARY_TASKS = [
  { id: 'all', titleKey: 'All directions' },
  { id: 'document', titleKey: 'Documents and invoices' },
  { id: 'vision', titleKey: 'Visual inspection' },
  { id: 'industry', titleKey: 'Industry operations' },
  { id: 'city', titleKey: 'Urban governance' },
  { id: 'language', titleKey: 'Language and knowledge' },
] as const

export const MODEL_LIBRARY_CAPABILITIES = [
  {
    titleKey: 'Invoice field detection',
    descriptionKey:
      'Identify key invoice fields such as invoice number, date, amount and purchaser for review and processing.',
    task: 'document',
  },
  {
    titleKey: 'OCR text recognition',
    descriptionKey:
      'Recognize text in images and scanned documents for indexing, search and subsequent processing.',
    task: 'document',
  },
  {
    titleKey: 'Receipt classification',
    descriptionKey:
      'Categorize receipts and supporting documents by their content to assist sorting and review.',
    task: 'document',
  },
  {
    titleKey: 'Contract field extraction',
    descriptionKey:
      'Extract contract elements such as parties, dates and amounts to support document review.',
    task: 'document',
  },
  {
    titleKey: 'Document layout analysis',
    descriptionKey:
      'Identify headings, paragraphs, tables and other document regions to preserve structure during processing.',
    task: 'document',
  },
  {
    titleKey: 'Seal detection',
    descriptionKey:
      'Locate seals in document images to support document review and verification workflows.',
    task: 'document',
  },
  {
    titleKey: 'Surface defect detection',
    descriptionKey:
      'Identify visible scratches, spots and other surface defects in inspection images.',
    task: 'vision',
  },
  {
    titleKey: 'Product appearance inspection',
    descriptionKey:
      'Examine product images for appearance issues to assist quality inspection.',
    task: 'vision',
  },
  {
    titleKey: 'Component recognition',
    descriptionKey:
      'Identify components in images to support assembly checks and inventory organization.',
    task: 'vision',
  },
  {
    titleKey: 'Object counting',
    descriptionKey:
      'Count target objects in images to assist inventory checks and production monitoring.',
    task: 'vision',
  },
  {
    titleKey: 'Image classification',
    descriptionKey:
      'Classify images into relevant categories to help organize and route visual data.',
    task: 'vision',
  },
  {
    titleKey: 'Image anomaly detection',
    descriptionKey:
      'Highlight unusual visual patterns for further inspection by a reviewer.',
    task: 'vision',
  },
  {
    titleKey: 'Safety helmet detection',
    descriptionKey:
      'Identify whether people in a scene are wearing safety helmets to assist safety inspection.',
    task: 'industry',
  },
  {
    titleKey: 'Protective clothing detection',
    descriptionKey:
      'Identify protective clothing in work scenes to support safety management.',
    task: 'industry',
  },
  {
    titleKey: 'Equipment status recognition',
    descriptionKey:
      'Recognize visible equipment states from images to assist operational inspection.',
    task: 'industry',
  },
  {
    titleKey: 'Work area intrusion detection',
    descriptionKey:
      'Identify people or objects entering designated areas to support site safety monitoring.',
    task: 'industry',
  },
  {
    titleKey: 'Smoke and fire recognition',
    descriptionKey:
      'Identify visible smoke or fire cues in images to support safety inspection.',
    task: 'industry',
  },
  {
    titleKey: 'Vehicle detection',
    descriptionKey:
      'Identify vehicles in images to support traffic observation and site management.',
    task: 'city',
  },
  {
    titleKey: 'Road occupancy detection',
    descriptionKey:
      'Identify objects occupying road space to support road inspection and management.',
    task: 'city',
  },
  {
    titleKey: 'Waste overflow detection',
    descriptionKey:
      'Identify overflowing waste containers or surrounding accumulation to assist sanitation inspection.',
    task: 'city',
  },
  {
    titleKey: 'Street environment inspection',
    descriptionKey:
      'Identify visible street environment issues to support routine urban inspection.',
    task: 'city',
  },
  {
    titleKey: 'Public facility inspection',
    descriptionKey:
      'Identify visible issues with public facilities to assist maintenance and inspection.',
    task: 'city',
  },
  {
    titleKey: 'Document summarization',
    descriptionKey:
      'Summarize the main points of documents to help readers review information efficiently.',
    task: 'language',
  },
  {
    titleKey: 'Information extraction',
    descriptionKey:
      'Extract specified entities and facts from text for structured organization and review.',
    task: 'language',
  },
  {
    titleKey: 'Text classification',
    descriptionKey:
      'Classify text by topic or type to support document routing and organization.',
    task: 'language',
  },
  {
    titleKey: 'Knowledge question answering',
    descriptionKey:
      'Answer questions using provided knowledge content to help users find relevant information.',
    task: 'language',
  },
] as const

// Explicit public repository references; no implied hosting or deployment.
export const MODEL_LIBRARY_SOURCES = [
  { owner: 'Qwen', name: 'Qwen3-8B', task: 'text' },
  { owner: 'deepseek-ai', name: 'DeepSeek-R1-Distill-Qwen-7B', task: 'text' },
  { owner: 'Qwen', name: 'Qwen2.5-VL-7B-Instruct', task: 'vision' },
  { owner: 'BAAI', name: 'bge-m3', task: 'embedding' },
] as const

export const MODEL_LIBRARY_TASK_LABELS = {
  text: 'Text generation',
  vision: 'Multimodal',
  embedding: 'Embedding',
} as const
