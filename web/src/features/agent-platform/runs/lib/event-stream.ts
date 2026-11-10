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
import { z } from 'zod'

import { useAuthStore } from '@/stores/auth-store'

import {
  isCurrentWorkspaceWriteSession,
  type WorkspaceWriteSession,
} from '../../lib/workspace-write-transport'
import {
  AgentRunApiError,
  decodeRunProblem,
  freshRunHeaders,
  requireRunSession,
  runDetailPath,
} from '../api'
import { runEventSchema, type RunEvent } from '../schemas'

const frameLimit = 16384
const streamLimit = 8 * 1024 * 1024
const utf8 = new TextEncoder()
const streamErrorSchema = z.strictObject({
  code: z.enum(['AG_PERMISSION_DENIED', 'AG_INTERNAL_ERROR']),
})

/** One bounded SSE connection; reconnection policy belongs to the observer. */
export class RunEventStreamDecoder {
  private buffer = ''
  private data: string[] = []
  private eventType = ''
  private eventId = ''
  private frameBytes = 0
  private eventTypeSeen = false
  private eventIdSeen = false
  private sequence: number

  constructor(
    private readonly runId: string,
    afterSeq: number,
    private readonly onEvent: (event: RunEvent) => void
  ) {
    if (!Number.isSafeInteger(afterSeq) || afterSeq < 0) {
      throw new AgentRunApiError('AG_INVALID_ARGUMENT', 400)
    }
    this.sequence = afterSeq
  }
  get lastSeq(): number {
    return this.sequence
  }

  finish(): void {
    if (this.buffer.endsWith('\r')) this.push('\n')
    // A truncated data frame is deliberately left uncommitted for reconnect.
  }

  push(chunk: string): void {
    this.buffer += chunk
    // A network chunk can contain an entire batch. Consume complete lines
    // before bounding the unfinished tail; frameBytes bounds each SSE frame.
    while (this.buffer.length) {
      const end = this.buffer.search(/[\r\n]/)
      if (
        end < 0 ||
        (this.buffer[end] === '\r' && end === this.buffer.length - 1)
      ) {
        if (utf8.encode(this.buffer).length + this.frameBytes > frameLimit) {
          throw new AgentRunApiError('INVALID_RESPONSE')
        }
        return
      }
      const line = this.buffer.slice(0, end)
      const width =
        this.buffer[end] === '\r' && this.buffer[end + 1] === '\n' ? 2 : 1
      this.buffer = this.buffer.slice(end + width)
      this.line(line)
    }
  }

  private line(line: string): void {
    this.frameBytes += utf8.encode(line).length + 1
    if (this.frameBytes > frameLimit) {
      throw new AgentRunApiError('INVALID_RESPONSE')
    }
    if (line === '') {
      this.dispatch()
      this.data = []
      this.eventType = ''
      this.eventId = ''
      this.frameBytes = 0
      this.eventTypeSeen = false
      this.eventIdSeen = false
      return
    }
    if (line.startsWith(':')) return
    const colon = line.indexOf(':')
    const field = colon < 0 ? line : line.slice(0, colon)
    let value = colon < 0 ? '' : line.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'data') this.data.push(value)
    if (field === 'event') {
      if (this.eventTypeSeen) throw new AgentRunApiError('INVALID_RESPONSE')
      this.eventTypeSeen = true
      this.eventType = value
    }
    if (field === 'id') {
      if (this.eventIdSeen) throw new AgentRunApiError('INVALID_RESPONSE')
      this.eventIdSeen = true
      this.eventId = value
    }
  }

  private dispatch(): void {
    if (!this.data.length) return
    let data: unknown
    try {
      data = JSON.parse(this.data.join('\n'))
    } catch {
      throw new AgentRunApiError('INVALID_RESPONSE')
    }
    if (this.eventType === 'stream.error') {
      const problem = streamErrorSchema.safeParse(data)
      if (!problem.success || this.eventIdSeen) {
        throw new AgentRunApiError('INVALID_RESPONSE')
      }
      throw new AgentRunApiError(
        problem.data.code,
        problem.data.code === 'AG_PERMISSION_DENIED' ? 403 : 500
      )
    }
    const event = runEventSchema.safeParse(data)
    if (
      !event.success ||
      event.data.run_id !== this.runId ||
      this.eventType !== event.data.type ||
      this.eventId !== `${this.runId}:${event.data.seq}`
    ) {
      throw new AgentRunApiError('INVALID_RESPONSE')
    }
    // SQL visibility can leave gaps; reconnect duplicates are harmless.
    if (event.data.seq <= this.sequence) return
    this.onEvent(event.data)
    this.sequence = event.data.seq
  }
}

export type RunEventStreamOptions = {
  workspaceId: string
  runId: string
  session: WorkspaceWriteSession
  afterSeq?: number
  signal?: AbortSignal
  onEvent: (event: RunEvent) => void
  onOpen?: () => void
}
export type RunEventStreamResult = {
  lastSeq: number
  reason: 'closed' | 'cursor_expired'
}

export async function streamRunEvents(
  options: RunEventStreamOptions
): Promise<RunEventStreamResult> {
  const path = `${runDetailPath(options.workspaceId, options.runId)}/events`
  const parser = new RunEventStreamDecoder(
    options.runId,
    options.afterSeq ?? 0,
    (event) => {
      requireRunSession(options.session, options.signal)
      options.onEvent(event)
    }
  )
  const headers = await freshRunHeaders(options.session, options.signal)
  const controller = new AbortController()
  const abort = () => controller.abort()
  const unsubscribe = useAuthStore.subscribe(() => {
    if (!isCurrentWorkspaceWriteSession(options.session)) controller.abort()
  })
  options.signal?.addEventListener('abort', abort, { once: true })
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  try {
    requireRunSession(options.session, options.signal)
    const response = await fetch(path, {
      method: 'GET',
      headers: {
        ...headers,
        Accept: 'text/event-stream',
        ...(parser.lastSeq > 0
          ? { 'Last-Event-ID': `${options.runId}:${parser.lastSeq}` }
          : {}),
      },
      signal: controller.signal,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
    })
    requireRunSession(options.session, options.signal)
    if (!response.ok) {
      reader = response.body?.getReader()
      const body = new TextDecoder('utf-8', { fatal: true })
      let content = ''
      let size = 0
      while (reader) {
        const chunk = await reader.read()
        requireRunSession(options.session, options.signal)
        if (chunk.done) break
        size += chunk.value.byteLength
        if (size > 65536) {
          throw new AgentRunApiError('INVALID_RESPONSE', response.status)
        }
        content += body.decode(chunk.value, { stream: true })
      }
      content += body.decode()
      let problem: AgentRunApiError
      try {
        problem = decodeRunProblem(JSON.parse(content), response.status)
      } catch {
        problem = new AgentRunApiError('REQUEST_FAILED', response.status)
      }
      if (problem.code === 'AG_EVENT_CURSOR_EXPIRED') {
        return { lastSeq: parser.lastSeq, reason: 'cursor_expired' }
      }
      throw problem
    }
    if (
      response.status !== 200 ||
      !/^text\/event-stream(?:;|$)/i.test(
        response.headers.get('content-type') ?? ''
      ) ||
      !response.headers
        .get('cache-control')
        ?.split(',')
        .some((item) => item.trim() === 'no-store') ||
      !/^[a-zA-Z0-9_.:-]{1,64}(?![\s\S])/.test(
        response.headers.get('x-oneapi-request-id') ?? ''
      ) ||
      !response.body
    ) {
      throw new AgentRunApiError('INVALID_RESPONSE', response.status)
    }
    options.onOpen?.()
    reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let bytes = 0
    while (true) {
      const chunk = await reader.read()
      requireRunSession(options.session, options.signal)
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > streamLimit) throw new AgentRunApiError('INVALID_RESPONSE')
      parser.push(decoder.decode(chunk.value, { stream: true }))
    }
    parser.push(decoder.decode())
    parser.finish()
    return { lastSeq: parser.lastSeq, reason: 'closed' }
  } catch (error) {
    requireRunSession(options.session, options.signal)
    if (controller.signal.aborted) throw new CanceledError()
    if (error instanceof AgentRunApiError) throw error
    throw new AgentRunApiError('REQUEST_FAILED', undefined, [], true)
  } finally {
    unsubscribe()
    options.signal?.removeEventListener('abort', abort)
    controller.abort()
    await reader?.cancel().catch(() => undefined)
    reader?.releaseLock()
  }
}
