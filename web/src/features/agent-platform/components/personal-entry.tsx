import { Navigate, useNavigate } from '@tanstack/react-router'
import { Bot, Network } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'

import { useWorkspaceWriteAttempt } from '../hooks/use-workspace-write-attempt'
import type { WorkspaceWriteSession } from '../lib/workspace-write-transport'
import {
  savePersonalWorkspace,
  type PersonalWorkspace,
} from '../personal-workspace-api'
import { usePersonalWorkspace } from '../queries'

export function PersonalEntry(props: {
  destination: 'agents' | 'collaboration'
}) {
  const { scope, query } = usePersonalWorkspace()
  if (!scope.signedIn || !scope.userId || !scope.sessionId) return null
  if (query.data?.kind === 'error' || query.isError) {
    return <ErrorState onRetry={() => void query.refetch()} />
  }
  if (!query.isFetchedAfterMount || query.data?.kind !== 'ready') {
    return <LoadingState />
  }
  const id = query.data.workspace?.workspace_id
  if (id) {
    return (
      <Navigate
        to={
          props.destination === 'agents'
            ? '/agent-platform/w/$workspace_id/agents'
            : '/agent-platform/w/$workspace_id/collaboration'
        }
        params={{ workspace_id: id }}
        replace
      />
    )
  }
  return (
    <StartPersonal
      key={`${scope.userId}:${scope.sessionId}`}
      destination={props.destination}
      workspace={query.data.workspace}
      session={{ userId: scope.userId, sessionId: scope.sessionId }}
    />
  )
}

function StartPersonal(props: {
  destination: 'agents' | 'collaboration'
  workspace: PersonalWorkspace | null
  session: WorkspaceWriteSession
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const attempt = useWorkspaceWriteAttempt(props.session)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const start = async () => {
    const controller = attempt.begin()
    if (!controller) return
    setBusy(true)
    setFailed(false)
    try {
      const workspace = await savePersonalWorkspace(
        {
          name: props.workspace?.name ?? t('Personal workspace'),
          description: props.workspace?.description ?? '',
          expected_revision: props.workspace?.revision ?? 0,
        },
        props.session,
        controller.signal
      )
      if (!workspace.workspace_id) {
        throw new Error('Missing workspace reference')
      }
      if (attempt.current(controller)) {
        await navigate({
          to:
            props.destination === 'agents'
              ? '/agent-platform/w/$workspace_id/agents'
              : '/agent-platform/w/$workspace_id/collaboration',
          params: { workspace_id: workspace.workspace_id },
        })
      }
    } catch {
      if (attempt.current(controller)) setFailed(true)
    } finally {
      if (attempt.current(controller)) setBusy(false)
      attempt.finish(controller)
    }
  }
  return (
    <>
      <EmptyState
        icon={props.destination === 'agents' ? Bot : Network}
        title={t('Start with your own idea')}
        description={t(
          'Create in your personal space. No team or workspace setup is needed.'
        )}
        action={
          <Button disabled={busy || failed} onClick={() => void start()}>
            {t(
              props.destination === 'agents'
                ? 'Create your first Agent'
                : 'Create your first workflow'
            )}
          </Button>
        }
      />
      {failed && (
        <ErrorState
          title={t('Unable to prepare your personal space')}
          description={t(
            'Refresh to check whether the space was created before trying again.'
          )}
          onRetry={() => window.location.reload()}
        />
      )}
    </>
  )
}
