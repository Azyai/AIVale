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
import { zodResolver } from '@hookform/resolvers/zod'
import { CancelledError, useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { useWorkspaceWriteAttempt } from '../../hooks/use-workspace-write-attempt'
import {
  isCurrentWorkspaceWriteSession,
  type WorkspaceWriteSession,
} from '../../lib/workspace-write-transport'
import {
  isAgentPlatformAvailable,
  useAgentPlatformCapabilities,
} from '../../queries'
import {
  AgentRunApiError,
  createDebugRun,
  createPublishedRun,
  listRunFundingTokens,
} from '../api'
import { parseRunInput } from '../lib/run-input'
import type {
  DebugRunInput,
  PublishedRunInput,
  RunAdmissionReceipt,
} from '../schemas'

const debugFormSchema = z.object({
  mode: z.enum(['debug', 'production']),
  fundingTokenId: z.string().min(1),
  input: z
    .string()
    .min(1)
    .refine((value) => parseRunInput(value) !== undefined),
})
export type RunDebugValues = z.infer<typeof debugFormSchema>
type RunIntent = { key: string; recoverBefore: number } & (
  | { mode: 'debug'; input: DebugRunInput }
  | { mode: 'production'; input: PublishedRunInput }
)
type Failure = 'unknown' | 'expired' | 'conflict' | 'unavailable' | 'error'
export type RunAdmissionOptions = {
  workspaceId: string
  agentId: string
  draftRevision: number
  currentVersionId?: string | null
  session: WorkspaceWriteSession
  verified: boolean
  disabled?: boolean
  hasUnsavedChanges?: boolean
  onAccessLost: () => void
  onAccepted?: (receipt: RunAdmissionReceipt) => void
  onRevisionConflict?: () => void
}

export function useRunAdmission(props: RunAdmissionOptions) {
  const capabilities = useAgentPlatformCapabilities()
  const runtimeAvailable =
    isAgentPlatformAvailable(capabilities) &&
    capabilities.fetchStatus === 'idle' &&
    capabilities.data?.worker_enabled === true
  const funding = useQuery({
    queryKey: [
      'agent-platform',
      'run-funding',
      props.session.userId,
      props.session.sessionId,
    ],
    enabled: props.verified && runtimeAvailable,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    refetchInterval: 30_000,
    meta: { errorToast: false, errorRedirect: false },
    queryFn: async ({ signal }) => {
      if (signal.aborted || !isCurrentWorkspaceWriteSession(props.session)) {
        throw new CancelledError({ silent: true })
      }
      const result = await listRunFundingTokens(signal)
      if (signal.aborted || !isCurrentWorkspaceWriteSession(props.session)) {
        throw new CancelledError({ silent: true })
      }
      return result
    },
  })
  const onAccessLost = props.onAccessLost
  useEffect(() => {
    if (
      funding.error instanceof AgentRunApiError &&
      [401, 403, 404].includes(funding.error.status ?? 0)
    ) {
      onAccessLost()
    }
  }, [funding.error, onAccessLost])
  const fundingLive =
    funding.isFetchedAfterMount &&
    funding.fetchStatus === 'idle' &&
    !funding.isError &&
    Boolean(funding.data)
  const [failure, setFailure] = useState<Failure>()
  const [receipt, setReceipt] = useState<RunAdmissionReceipt>()
  const intent = useRef<RunIntent | null>(null)
  const attempt = useWorkspaceWriteAttempt(props.session)
  const gate = useRef(false)
  gate.current =
    props.verified &&
    !props.disabled &&
    !props.hasUnsavedChanges &&
    runtimeAvailable
  const form = useForm<RunDebugValues>({
    resolver: zodResolver(debugFormSchema),
    defaultValues: { mode: 'debug', fundingTokenId: '', input: '' },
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
  const busy = creation.isPending || form.formState.isSubmitting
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
        if (field === 'funding_token_id') {
          form.setError('fundingTokenId', { type: 'server' })
        }
      }
      intent.current = null
      setFailure('error')
      return
    }
    setFailure('unknown')
  }
  async function commit(operation: RunIntent) {
    if (!gate.current || creation.isPending) return
    if (Date.now() >= operation.recoverBefore) {
      setFailure('expired')
      return
    }
    const controller = attempt.begin()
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
    if (!gate.current || busy || intent.current || !fundingLive) return
    if (
      !funding.data?.items.some((item) => item.id === values.fundingTokenId)
    ) {
      form.setError('fundingTokenId', { type: 'server' })
      return
    }
    const input = parseRunInput(values.input)
    if (!input) return
    const common = { input, funding_token_id: values.fundingTokenId }
    // The server retains receipts for at least 24 hours. Stop before that floor.
    const reference = {
      key: crypto.randomUUID(),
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
    await commit(operation)
  })
  return {
    capabilities,
    funding,
    fundingLive,
    runtimeAvailable,
    form,
    busy,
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
