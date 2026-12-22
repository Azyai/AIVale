import { z } from 'zod'

import { workspaceIdSchema } from '@/features/agent-platform/lib/workspace-read-transport'

export const splitModeSchema = z.enum([
  'recursive',
  'heading',
  'paragraph',
  'fixed',
  'qa',
  'parent_child',
])
export const childChunkSizeSchema = z.number().int().min(50).max(1000)
export const splitOptionsSchema = z
  .object({
    split_mode: splitModeSchema,
    chunk_size: z.number().int().min(100).max(2000),
    chunk_overlap: z.number().int().min(0).max(400),
    child_chunk_size: childChunkSizeSchema,
  })
  .superRefine((value, context) => {
    if (
      value.split_mode === 'parent_child' &&
      value.chunk_overlap >= value.child_chunk_size
    ) {
      context.addIssue({
        code: 'custom',
        path: ['chunk_overlap'],
        message: 'Overlap must be smaller than child chunk size.',
      })
    }
    if (value.chunk_overlap >= value.chunk_size) {
      context.addIssue({
        code: 'custom',
        path: ['chunk_overlap'],
        message: 'Overlap must be smaller than chunk size.',
      })
    }
    if (
      value.split_mode === 'parent_child' &&
      value.child_chunk_size >= value.chunk_size
    ) {
      context.addIssue({
        code: 'custom',
        path: ['child_chunk_size'],
        message: 'Child chunks must be smaller than parent chunks.',
      })
    }
  })
export type SplitOptions = z.infer<typeof splitOptionsSchema>
export const defaultSplitOptions: SplitOptions = {
  split_mode: 'recursive',
  chunk_size: 800,
  chunk_overlap: 100,
  child_chunk_size: 250,
}
export const knowledgeBaseInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .refine((value) => new TextEncoder().encode(value).length <= 256),
  description: z
    .string()
    .trim()
    .refine((value) => new TextEncoder().encode(value).length <= 4000),
})
export type KnowledgeBaseInput = z.infer<typeof knowledgeBaseInputSchema>
export const knowledgeBaseSchema = z.object({
  id: workspaceIdSchema,
  name: z.string(),
  description: z.string(),
  revision: z.number().int().positive(),
  document_count: z.number().int().nonnegative(),
  chunk_count: z.number().int().nonnegative(),
  character_count: z.number().int().nonnegative(),
  retrieval_mode: z.literal('lexical'),
  created_at: z.number(),
  updated_at: z.number(),
})
export type KnowledgeBase = z.infer<typeof knowledgeBaseSchema>
export const knowledgeDocumentSchema = z.object({
  id: workspaceIdSchema,
  knowledge_base_id: workspaceIdSchema,
  source_document_id: workspaceIdSchema.optional(),
  source_run_id: workspaceIdSchema.optional(),
  name: z.string(),
  media_type: z.string(),
  byte_size: z.number().int().nonnegative(),
  character_count: z.number().int().nonnegative(),
  chunk_count: z.number().int().nonnegative(),
  content_hash: z.string(),
  status: z.string(),
  revision: z.number().int().positive(),
  split_mode: splitModeSchema,
  chunk_size: z.number(),
  chunk_overlap: z.number(),
  child_chunk_size: z.number(),
  created_at: z.number(),
  updated_at: z.number(),
})
export type KnowledgeDocument = z.infer<typeof knowledgeDocumentSchema>
export const knowledgeChunkSchema = z.object({
  id: z.string(),
  document_id: z.string(),
  knowledge_base_id: z.string(),
  document_name: z.string(),
  ordinal: z.number().int().nonnegative(),
  heading: z.string(),
  content: z.string(),
  parent_content: z.string().optional(),
  content_hash: z.string(),
  character_count: z.number().int().nonnegative(),
  score: z.number().optional(),
})
export type KnowledgeChunk = z.infer<typeof knowledgeChunkSchema>
export const documentDetailSchema = z.object({
  document: knowledgeDocumentSchema,
  chunks: z.array(knowledgeChunkSchema),
})
export const knowledgePreviewSchema = z.object({
  name: z.string(),
  character_count: z.number(),
  chunk_count: z.number(),
  content_hash: z.string(),
  split_mode: splitModeSchema,
  chunk_size: z.number(),
  chunk_overlap: z.number(),
  child_chunk_size: z.number(),
  chunks: z.array(knowledgeChunkSchema),
})
export type KnowledgePreview = z.infer<typeof knowledgePreviewSchema>
export const knowledgeSearchSchema = z.object({
  retrieval_mode: z.enum(['lexical', 'hybrid']),
  retrieval_degraded: z.boolean().optional(),
  hits: z.array(knowledgeChunkSchema),
})
export type KnowledgeSearchResult = z.infer<typeof knowledgeSearchSchema>

export function knowledgeFileProblem(file: File): string | undefined {
  if (!/\.(txt|md|markdown|docx)$/i.test(file.name)) {
    return 'Choose a TXT, Markdown or DOCX document.'
  }
  if (file.size === 0) return 'This file is empty. Choose a document with text.'
  if (file.size > 5 * 1024 * 1024) return 'Documents must be 5 MiB or smaller.'
  return undefined
}

export function pastedSource(
  name: string,
  text: string
): { file?: File; problem?: string } {
  if (!text.trim()) return {}
  const fileName = /\.(md|txt|markdown)$/i.test(name) ? name : `${name}.md`
  if (
    /[\\/\p{Cc}]/u.test(fileName) ||
    new TextEncoder().encode(fileName).length > 256
  ) {
    return {
      problem:
        'Use a source name of up to 256 UTF-8 bytes including its extension, without slashes or control characters.',
    }
  }
  const file = new File([text], fileName, {
    type: /\.txt$/i.test(fileName) ? 'text/plain' : 'text/markdown',
  })
  if (file.size > 1024 * 1024) {
    return { problem: 'Keep pasted text within 1 MiB.' }
  }
  return { file }
}
