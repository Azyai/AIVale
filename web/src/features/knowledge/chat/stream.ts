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
import { CanceledError } from 'axios'

import {
  isCurrentWorkspaceWriteSession,
  type WorkspaceWriteSession,
} from '@/features/agent-platform/lib/workspace-write-transport'
import {
  freshRunHeaders,
  requireRunSession,
} from '@/features/agent-platform/runs/api'
import {
  isStreamDoneMessage,
  parseStreamMessageUpdates,
} from '@/features/playground/lib/streaming/stream-utils'
import { useAuthStore } from '@/stores/auth-store'

import { knowledgeBasePath } from '../api'

export class KnowledgeAnswerError extends Error {
  constructor(
    readonly status?: number,
    readonly accessDenied = false,
    readonly insufficientBalance = false
  ) {
    super('Knowledge answer unavailable')
  }
}

/** One ordinary billed relay request. A lost stream is never automatically replayed. */
export async function streamKnowledgeAnswer(options: {
  workspaceId: string
  baseId: string
  model: string
  input: string
  session: WorkspaceWriteSession
  signal: AbortSignal
  onText: (text: string) => void
}): Promise<string> {
  if (
    ![options.workspaceId, options.baseId].every((id) =>
      /^[1-9][0-9]*$/.test(id)
    )
  ) {
    throw new KnowledgeAnswerError(400)
  }
  const body = JSON.stringify({
    model: options.model,
    messages: [{ role: 'user', content: options.input }],
    stream: true,
    max_tokens: 2048,
  })
  if (new TextEncoder().encode(body).length > 32768) {
    throw new KnowledgeAnswerError(413)
  }
  const headers = await freshRunHeaders(options.session, options.signal)
  const controller = new AbortController()
  const abort = () => controller.abort()
  options.signal.addEventListener('abort', abort, { once: true })
  const unsubscribe = useAuthStore.subscribe(() => {
    if (!isCurrentWorkspaceWriteSession(options.session)) controller.abort()
  })
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let answer = '',
    done = false
  try {
    requireRunSession(options.session, options.signal)
    const response = await fetch(
      `${knowledgeBasePath(options.workspaceId, options.baseId)}/chat/completions`,
      {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body,
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'same-origin',
        redirect: 'error',
      }
    )
    requireRunSession(options.session, options.signal)
    if (!response.ok) {
      // Only workspace/session denials clear private documents. A wallet or
      // model denial leaves the conversation available for correction.
      const payload = (await response.json().catch(() => null)) as {
        code?: string
        error?: { code?: string }
      } | null
      throw new KnowledgeAnswerError(
        response.status,
        !!payload?.code &&
          [
            'AG_PERMISSION_DENIED',
            'AG_AUTH_REQUIRED',
            'AG_RESOURCE_NOT_FOUND',
          ].includes(payload.code),
        payload?.error?.code === 'insufficient_user_quota'
      )
    }
    if (
      !response.headers.get('content-type')?.includes('text/event-stream') ||
      !response.body
    ) {
      throw new KnowledgeAnswerError()
    }
    reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let buffer = '',
      data: string[] = [],
      bytes = 0,
      frameBytes = 0
    const consume = (line: string) => {
      frameBytes += line.length
      if (frameBytes > 1024 * 1024) throw new KnowledgeAnswerError()
      if (line === '') {
        const frame = data.join('\n')
        data = []
        frameBytes = 0
        if (!frame || done) return
        if (isStreamDoneMessage(frame)) {
          done = true
          return
        }
        const parsed = JSON.parse(frame) as { error?: unknown }
        if (parsed.error) throw new KnowledgeAnswerError()
        for (const update of parseStreamMessageUpdates(frame)) {
          if (update.type === 'content') {
            if (typeof update.chunk !== 'string') {
              throw new KnowledgeAnswerError()
            }
            answer += update.chunk
            requireRunSession(options.session, options.signal)
            options.onText(answer)
          }
        }
      } else if (line.startsWith('data:')) {
        data.push(line.slice(5).replace(/^ /, ''))
      }
    }
    while (!done) {
      const chunk = await reader.read()
      requireRunSession(options.session, options.signal)
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > 4 * 1024 * 1024) throw new KnowledgeAnswerError()
      buffer += decoder.decode(chunk.value, { stream: true })
      while (buffer.length) {
        const index = buffer.search(/[\r\n]/)
        if (
          index < 0 ||
          (buffer[index] === '\r' && index === buffer.length - 1)
        ) {
          break
        }
        const line = buffer.slice(0, index),
          width = buffer[index] === '\r' && buffer[index + 1] === '\n' ? 2 : 1
        buffer = buffer.slice(index + width)
        consume(line)
      }
      if (buffer.length > 1024 * 1024) throw new KnowledgeAnswerError()
    }
    if (!done || !answer.trim()) throw new KnowledgeAnswerError()
    return answer
  } catch (error) {
    if (
      options.signal.aborted ||
      !isCurrentWorkspaceWriteSession(options.session)
    ) {
      throw new CanceledError()
    }
    throw error
  } finally {
    await reader?.cancel().catch(() => {})
    reader?.releaseLock()
    controller.abort()
    unsubscribe()
    options.signal.removeEventListener('abort', abort)
  }
}
