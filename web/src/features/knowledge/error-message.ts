import { AgentWorkspaceWriteError } from '@/features/agent-platform/lib/workspace-write-transport'

const fieldMessages = {
  split_mode:
    'Choose a supported strategy. Question-answer splitting requires explicit Q: and A: pairs.',
  chunk_size:
    'Use 100–2,000 characters per chunk and at most 250 chunks. Increase the size for long Q/A pairs, or choose recursive splitting.',
  chunk_overlap:
    'Overlap must be 0–400 characters and smaller than the chunk size. In parent-child mode, it must also be smaller than the child size.',
  child_chunk_size:
    'Use 50–1,000 characters for child chunks, smaller than the parent chunk size.',
  file: 'Choose a nonempty UTF-8 TXT or Markdown file, or a valid DOCX. Keep the file name within 256 UTF-8 bytes.',
  content:
    'The document has no usable text or exceeds the text limit. Use extractable text up to 1 MiB.',
  name: 'Keep the name within 256 UTF-8 bytes.',
  description: 'Keep the description within 4,000 UTF-8 bytes.',
  query: 'Enter a search query up to 2,000 UTF-8 bytes.',
  top_k: 'Choose between 1 and 8 retrieved chunks.',
  expected_revision:
    'This source changed. Refresh and review the latest version before trying again.',
} as const

export type KnowledgeErrorField = keyof typeof fieldMessages
export function isKnowledgeErrorField(
  value: unknown
): value is KnowledgeErrorField {
  return typeof value === 'string' && Object.hasOwn(fieldMessages, value)
}

/** Only local copy is displayed; server messages and unknown field paths are discarded. */
export function knowledgeErrorMessage(error: unknown): string {
  if (error instanceof AgentWorkspaceWriteError) {
    if (error.code === 'AG_INVALID_ARGUMENT') {
      const field = error.fields.find(isKnowledgeErrorField)
      return field
        ? fieldMessages[field]
        : 'The document or settings were rejected. Check the file type, text content and chunk limits.'
    }
    if (error.code === 'AG_PAYLOAD_TOO_LARGE') {
      return 'This document exceeds the import limits. Use a smaller file or increase the chunk size.'
    }
    if (error.code === 'AG_DRAFT_REVISION_CONFLICT') {
      return fieldMessages.expected_revision
    }
    if (error.code === 'AG_IDEMPOTENCY_CONFLICT') {
      return 'This import request changed. Refresh the list to check the original result before starting a new import.'
    }
  }
  return 'The knowledge request failed. Check your connection and try again.'
}
