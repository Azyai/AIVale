import { Link } from '@tanstack/react-router'
import { UserRound } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useWorkspaceWriteAttempt } from '@/features/agent-platform/hooks/use-workspace-write-attempt'
import { savePersonalWorkspace } from '@/features/agent-platform/personal-workspace-api'
import { usePersonalWorkspace } from '@/features/agent-platform/queries'
import { handleServerError } from '@/lib/handle-server-error'

import type { KnowledgeDirectoryState } from './directory'

export function KnowledgeWorkspacePicker(props: {
  directory: KnowledgeDirectoryState
  onSelect: (id: string) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [busy, setBusy] = useState(false)
  const personal = usePersonalWorkspace()
  const existing =
    personal.query.data?.kind === 'ready'
      ? personal.query.data.workspace
      : undefined
  const attempt = useWorkspaceWriteAttempt(
    personal.scope.userId && personal.scope.sessionId
      ? { userId: personal.scope.userId, sessionId: personal.scope.sessionId }
      : { userId: 0, sessionId: '' }
  )
  const preparePersonal = async () => {
    if (
      !personal.scope.userId ||
      !personal.scope.sessionId ||
      personal.query.data?.kind !== 'ready'
    ) {
      return
    }
    if (existing?.workspace_id) {
      props.onSelect(existing.workspace_id)
      return
    }
    const controller = attempt.begin()
    if (!controller) return
    setBusy(true)
    try {
      const created = await savePersonalWorkspace(
        {
          name: existing?.name ?? t('Personal workspace'),
          description: existing?.description ?? '',
          expected_revision: existing?.revision ?? 0,
        },
        { userId: personal.scope.userId, sessionId: personal.scope.sessionId },
        controller.signal
      )
      if (attempt.current(controller) && created.workspace_id) {
        props.directory.refresh()
        props.onSelect(created.workspace_id)
      }
    } catch (error) {
      if (attempt.current(controller)) {
        handleServerError(error)
        void personal.query.refetch()
      }
    } finally {
      if (attempt.current(controller)) setBusy(false)
      attempt.finish(controller)
    }
  }
  let personalLabel = 'Create personal knowledge space'
  if (existing?.workspace_id) personalLabel = 'Open personal knowledge'
  if (busy) personalLabel = 'Preparing...'
  return (
    <section className='knowledge-workspace-picker'>
      <div className='knowledge-intro'>
        <h1>{t('Your knowledge')}</h1>
        <p>
          {t(
            'Your personal and shared knowledge bases appear in the sidebar. Choose a workspace only when you want to change where you work.'
          )}
        </p>
      </div>
      <div className='knowledge-personal-entry'>
        <UserRound size={22} aria-hidden='true' />
        <div>
          <h2>{t('Personal knowledge')}</h2>
          <p>
            {t('Private documents belong to your personal knowledge space.')}
          </p>
        </div>
        <Button
          disabled={
            busy ||
            personal.query.isFetching ||
            personal.query.data?.kind !== 'ready'
          }
          onClick={() => void preparePersonal()}
        >
          {t(personalLabel)}
        </Button>
      </div>
      {props.directory.personalError && (
        <ErrorState
          className='min-h-0'
          title={t('Unable to load personal knowledge')}
          onRetry={props.directory.retry}
        />
      )}
      <Field>
        <FieldLabel htmlFor={id}>{t('Browse a workspace')}</FieldLabel>
        <NativeSelect
          id={id}
          value=''
          disabled={busy || !props.directory.workspaces.length}
          onChange={(event) => {
            if (event.target.value) props.onSelect(event.target.value)
          }}
        >
          <NativeSelectOption value=''>
            {t('Choose an optional workspace filter')}
          </NativeSelectOption>
          {props.directory.workspaces.map((workspace) => (
            <NativeSelectOption key={workspace.id} value={workspace.id}>
              {workspace.name} · {t(workspace.personal ? 'Personal' : 'Team')}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      {props.directory.workspaceListError && (
        <ErrorState
          className='min-h-0'
          title={t('Unable to load shared knowledge')}
          onRetry={props.directory.retry}
        />
      )}
      <div className='flex flex-wrap gap-2'>
        {props.directory.hasMore && (
          <Button
            variant='outline'
            disabled={props.directory.refreshing}
            onClick={props.directory.loadMore}
          >
            {t('Load more workspaces')}
          </Button>
        )}
        <Button
          variant='ghost'
          render={<Link to='/agent-platform/workspaces' />}
        >
          {t('Manage workspaces')}
        </Button>
      </div>
    </section>
  )
}
