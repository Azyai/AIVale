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
import { randomUUID } from '@/lib/random-id'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { useWorkspaceWriteAttempt } from '../../hooks/use-workspace-write-attempt'
import type { WorkspaceWriteSession } from '../../lib/workspace-write-transport'
import {
  isAgentPlatformAvailable,
  useAgentPlatformCapabilities,
} from '../../queries'
import { AgentRunApiError, createDebugRun, createPublishedRun } from '../api'
import { parseRunSubmission } from '../lib/run-input'
import type {
  DebugRunInput,
  PublishedRunInput,
  RunAdmissionReceipt,
} from '../schemas'

const debugFormSchema = z
  .object({
    mode: z.enum(['debug', 'production']),
    inputFormat: z.enum(['text', 'json']),
    input: z.string().min(1),
  })
  .refine(
    (values) =>
      parseRunSubmission(values.input, values.inputFormat) !== undefined,
    { path: ['input'] }
  )
export type RunDebugValues = z.infer<typeof debugFormSchema>
type RunIntent = { key: string; recoverBefore: number } & (
  | { mode: 'debug'; input: DebugRunInput }
  | { mode: 'production'; input: PublishedRunInput }
)
type Failure =
  | 'unknown'
  | 'expired'
  | 'conflict'
  | 'unavailable'
  | 'error'
  | 'funding'
export type RunAdmissionOptions = {
  workspaceId: string
  agentId: string
  draftRevision: number
  currentVersionId?: string | null
  session: WorkspaceWriteSession
  verified: boolean
  disabled?: boolean
  hasUnsavedChanges?: boolean
  publishedOnly?: boolean
  onAccessLost: () => void
  onAccepted?: (receipt: RunAdmissionReceipt) => void
  onRevisionConflict?: () => void
  initialInput?: string
  metadata?: PublishedRunInput['metadata']
  prepareInput?: (
    input: PublishedRunInput['input'],
    signal: AbortSignal
  ) => Promise<PublishedRunInput['input'] | undefined>
}

export function useRunAdmission(props: RunAdmissionOptions) {
  const capabilities = useAgentPlatformCapabilities()
  const runtimeAvailable =
    isAgentPlatformAvailable(capabilities) &&
    capabilities.fetchStatus === 'idle' &&
    capabilities.data?.worker_enabled === true
  const [failure, setFailure] = useState<Failure>()
  const [receipt, setReceipt] = useState<RunAdmissionReceipt>()
  const [preparing, setPreparing] = useState(false)
  const [preparationError, setPreparationError] = useState<unknown>()
  const submitting = useRef(false)
  const intent = useRef<RunIntent | null>(null)
  const attempt = useWorkspaceWriteAttempt(props.session)
  const gate = useRef(false)
  gate.current =
    props.verified &&
    !props.disabled &&
    !props.hasUnsavedChanges &&
    (!props.publishedOnly || Boolean(props.currentVersionId)) &&
    runtimeAvailable
  const form = useForm<RunDebugValues>({
    resolver: zodResolver(debugFormSchema),
    defaultValues: {
      mode: props.publishedOnly ? 'production' : 'debug',
      inputFormat: 'text',
      input: props.initialInput ?? '',
    },
  })
  const creation = useMutation({
    mutationFn: (operation: { intent: RunIntent; signal: AbortSignal }) => {
      const current = operation.intent
      if (current.mode === 'debug') {
        return createDebugRun(
          props.workspaceId,
          props.agentId,
          current.input,
          current.key,
          props.session,
          operation.signal
        )
      }
      return createPublishedRun(
        props.workspaceId,
        props.agentId,
        current.input,
        current.key,
        props.session,
        operation.signal
      )
    },
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    meta: { errorToast: false, errorRedirect: false },
  })
  const busy = preparing || creation.isPending || form.formState.isSubmitting
  const unresolved = failure === 'unknown' || failure === 'expired'

  function reject(error: unknown, recovering: boolean) {
    if (recovering) {
      setFailure('unknown')
      if (
        error instanceof AgentRunApiError &&
        [401, 403, 404].includes(error.status ?? 0)
      ) {
        props.onAccessLost()
      }
      return
    }
    if (error instanceof AgentRunApiError) {
      if ([401, 403, 404].includes(error.status ?? 0)) props.onAccessLost()
      if (error.code === 'AG_DRAFT_REVISION_CONFLICT') {
        intent.current = null
        setFailure('conflict')
        props.onRevisionConflict?.()
        return
      }
      if (error.code === 'AG_FUNDING_UNAVAILABLE') {
        intent.current = null
        setFailure('funding')
        return
      }
      if (error.code === 'AG_RUNTIME_UNAVAILABLE') {
        intent.current = null
        setFailure('unavailable')
        void capabilities.refetch()
        return
      }
      if (
        error.retryable ||
        error.code === 'INVALID_RESPONSE' ||
        error.code === 'AG_REQUEST_IN_PROGRESS' ||
        error.code === 'AG_IDEMPOTENCY_CONFLICT' ||
        (error.status ?? 0) >= 500
      ) {
        setFailure('unknown')
        return
      }
      for (const field of error.fields) {
        if (field === 'input' || field.startsWith('input.')) {
          form.setError('input', { type: 'server' })
        }
      }
      intent.current = null
      setFailure('error')
      return
    }
    setFailure('unknown')
  }
  async function commit(operation: RunIntent, prepared?: AbortController) {
    if (!gate.current || creation.isPending) return
    if (Date.now() >= operation.recoverBefore) {
      setFailure('expired')
      return
    }
    const controller = prepared ?? attempt.begin()
    if (!controller) return
    const recovering = failure === 'unknown'
    try {
      const result = await creation.mutateAsync({
        intent: operation,
        signal: controller.signal,
      })
      if (!attempt.current(controller)) return
      setReceipt(result)
      intent.current = null
      setFailure(undefined)
      props.onAccepted?.(result)
    } catch (error) {
      if (attempt.current(controller)) reject(error, recovering)
    } finally {
      attempt.finish(controller)
    }
  }
  const submit = form.handleSubmit(async (values) => {
    if (!gate.current || busy || submitting.current || intent.current) {
      return
    }
    if (props.publishedOnly && values.mode !== 'production') return
    let input = parseRunSubmission(values.input, values.inputFormat)
    if (!input) return
    const controller = attempt.begin()
    if (!controller) return
    submitting.current = true
    setPreparationError(undefined)
    setFailure(undefined)
    try {
      if (props.prepareInput) {
        setPreparing(true)
        try {
          input = await props.prepareInput(input, controller.signal)
          if (!attempt.current(controller) || !gate.current) return
          if (!input) return
          // Apply the same byte, shape and lossless JSON limits after enrichment.
          input = parseRunSubmission(JSON.stringify(input), 'json')
          if (!input) {
            throw new Error('Prepared run input exceeds the input limit')
          }
        } catch (error) {
          if (attempt.current(controller) && gate.current) {
            setPreparationError(error)
          }
          return
        } finally {
          setPreparing(false)
        }
      }
      const common = {
        input,
        ...(props.metadata ? { metadata: props.metadata } : {}),
      }
      // The server retains receipts for at least 24 hours. Stop before that floor.
      const reference = {
        key: randomUUID(),
        recoverBefore: Date.now() + 23 * 60 * 60 * 1000,
      }
      let operation: RunIntent
      if (values.mode === 'debug') {
        operation = {
          ...reference,
          mode: 'debug',
          input: { ...common, draft_revision: props.draftRevision },
        }
      } else {
        if (!props.currentVersionId) return
        operation = {
          ...reference,
          mode: 'production',
          input: { ...common, version_id: props.currentVersionId },
        }
      }
      intent.current = operation
      setFailure(undefined)
      setReceipt(undefined)
      await commit(operation, controller)
    } finally {
      attempt.finish(controller)
      submitting.current = false
    }
  })
  return {
    capabilities,
    runtimeAvailable,
    form,
    busy,
    preparing,
    preparationError,
    failure,
    unresolved,
    receipt,
    allowed: gate.current,
    submit,
    recover() {
      if (intent.current) void commit(intent.current)
    },
  }
}
