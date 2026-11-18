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
import { z } from 'zod'

import { workspaceIdSchema } from '@/features/agent-platform/lib/workspace-read-transport'
import {
  workspaceWriteDescriptionSchema,
  workspaceWriteNameSchema,
} from '@/features/agent-platform/lib/workspace-write-fields'

export const datasetPurposeSchema = z.enum([
  'general',
  'evaluation',
  'retrieval',
])
export const datasetFormSchema = z.object({
  name: workspaceWriteNameSchema,
  description: workspaceWriteDescriptionSchema,
  purpose: datasetPurposeSchema,
})
export type DatasetFormValues = z.infer<typeof datasetFormSchema>

export const datasetSearchSchema = z.object({
  workspace_id: workspaceIdSchema.optional().catch(undefined),
  dataset_id: workspaceIdSchema.optional().catch(undefined),
  version_id: workspaceIdSchema.optional().catch(undefined),
  page: z.coerce.number().int().min(1).catch(1),
  page_size: z.coerce.number().int().min(1).max(100).catch(20),
  q: z.string().max(128).catch(''),
})
export type DatasetSearch = z.infer<typeof datasetSearchSchema>

export const datasetSchema = z.object({
  id: workspaceIdSchema,
  workspace_id: workspaceIdSchema,
  name: z.string(),
  description: z.string(),
  purpose: datasetPurposeSchema,
  revision: z.number().int().positive(),
  latest_version_id: workspaceIdSchema.nullable(),
  version_count: z.number().int().nonnegative(),
  total_bytes: z.number().int().nonnegative(),
  created_at: z.number(),
  updated_at: z.number(),
})
export type Dataset = z.infer<typeof datasetSchema>

export const versionSchema = z.object({
  id: workspaceIdSchema,
  dataset_id: workspaceIdSchema,
  version: z.number().int().positive(),
  filename: z.string(),
  format: z.enum(['csv', 'jsonl', 'txt', 'md']),
  size_bytes: z.number().int().nonnegative(),
  row_count: z.number().int().nonnegative(),
  columns: z.array(z.string()),
  sha256: z.string(),
  created_at: z.number(),
})
export type DatasetVersion = z.infer<typeof versionSchema>
export const versionDetailSchema = versionSchema.extend({
  preview: z.array(z.array(z.string())).max(20),
})
export type DatasetVersionDetail = z.infer<typeof versionDetailSchema>

export const datasetPageSchema = z.object({
  items: z.array(datasetSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  page_size: z.number().int().positive(),
})
export const versionPageSchema = z.object({
  items: z.array(versionSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  page_size: z.number().int().positive(),
})
export type DatasetPage = z.infer<typeof datasetPageSchema>
export type VersionPage = z.infer<typeof versionPageSchema>

export const datasetUploadMaxBytes = 2 * 1024 * 1024
export function datasetFileError(file: File): string | undefined {
  if (!/\.(csv|jsonl|txt|md)$/i.test(file.name)) {
    return 'Choose a CSV, JSONL, TXT, or MD file.'
  }
  if (file.size === 0) return 'The selected file is empty.'
  if (file.size > datasetUploadMaxBytes) {
    return 'The file exceeds the 2 MiB limit.'
  }
  return undefined
}
