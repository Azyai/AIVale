/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

// Public repository references, not hosted assets or deployment inventory.
// No inferred licenses, resource requirements, availability or usage counts.
export const MODEL_LIBRARY_SOURCES = [
  { owner: 'Qwen', name: 'Qwen3-8B', task: 'text' },
  {
    owner: 'deepseek-ai',
    name: 'DeepSeek-R1-Distill-Qwen-7B',
    task: 'text',
  },
  { owner: 'Qwen', name: 'Qwen2.5-VL-7B-Instruct', task: 'vision' },
  { owner: 'BAAI', name: 'bge-m3', task: 'embedding' },
] as const

export const MODEL_LIBRARY_TASKS = [
  { id: 'all', titleKey: 'All tasks' },
  { id: 'text', titleKey: 'Text generation' },
  { id: 'vision', titleKey: 'Multimodal' },
  { id: 'embedding', titleKey: 'Embedding' },
] as const

export const MODEL_LIBRARY_TASK_LABELS = {
  text: 'Text generation',
  vision: 'Multimodal',
  embedding: 'Embedding',
} as const
