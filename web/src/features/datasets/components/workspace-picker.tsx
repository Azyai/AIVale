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
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useWorkspaceWriteAttempt } from '@/features/agent-platform/hooks/use-workspace-write-attempt'
import { defaultWorkspaceListSearch } from '@/features/agent-platform/lib/workspace-list-search'
import type { WorkspaceWriteSession } from '@/features/agent-platform/lib/workspace-write-transport'
import { savePersonalWorkspace } from '@/features/agent-platform/personal-workspace-api'
import {
  useAgentWorkspaces,
  usePersonalWorkspace,
} from '@/features/agent-platform/queries'
import { handleServerError } from '@/lib/handle-server-error'

import { DatasetPagination } from './pagination'

export function WorkspacePicker(props: {
  session: WorkspaceWriteSession
  selected?: string
  onSelect: (id: string) => void
}) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [page, setPage] = useState(1)
  const personal = usePersonalWorkspace()
  const team = useAgentWorkspaces({
    ...defaultWorkspaceListSearch,
    page,
    page_size: 20,
  })
  const attempt = useWorkspaceWriteAttempt(props.session)
  const personalData =
    personal.query.data?.kind === 'ready'
      ? personal.query.data.workspace
      : undefined
  const prepare = useMutation({
    mutationFn: async () => {
      const controller = attempt.begin()
      if (!controller) return
      try {
        const workspace = await savePersonalWorkspace(
          {
            name: personalData?.name ?? t('Personal workspace'),
            description: personalData?.description ?? '',
            expected_revision: personalData?.revision ?? 0,
          },
          props.session,
          controller.signal
        )
        if (attempt.current(controller)) return workspace
      } finally {
        attempt.finish(controller)
      }
    },
    onSuccess: (workspace) => {
      if (!workspace?.workspace_id) return
      void client.invalidateQueries({ queryKey: personal.queryKey })
      props.onSelect(workspace.workspace_id)
    },
    onError: (error) =>
      handleServerError(error, t('Unable to prepare your personal space')),
  })
  if (
    personal.query.isError ||
    personal.query.data?.kind === 'error' ||
    team.query.isError
  ) {
    return (
      <ErrorState
        title={t('Unable to load workspaces')}
        onRetry={() => {
          void personal.query.refetch()
          void team.query.refetch()
        }}
      />
    )
  }
  if (!personal.query.isFetchedAfterMount || !team.query.isFetchedAfterMount) {
    return <LoadingState message={t('Loading workspaces...')} />
  }
  const items =
    team.query.data?.items.filter(
      (workspace) => workspace.id !== personalData?.workspace_id
    ) ?? []
  const selectionVisible =
    props.selected === personalData?.workspace_id ||
    items.some((item) => item.id === props.selected)
  return (
    <section
      className='bg-muted/20 space-y-4 rounded-xl border p-4 sm:p-5'
      aria-label={t('Workspace selection')}
    >
      <div className='flex flex-wrap items-end gap-3'>
        <Field className='min-w-0 flex-1 sm:max-w-md'>
          <FieldLabel htmlFor='dataset-workspace'>{t('Workspace')}</FieldLabel>
          <NativeSelect
            id='dataset-workspace'
            value={props.selected ?? ''}
            onChange={(event) => {
              if (event.currentTarget.value) {
                props.onSelect(event.currentTarget.value)
              }
            }}
          >
            <NativeSelectOption value='' disabled>
              {t('Choose a workspace')}
            </NativeSelectOption>
            {props.selected && !selectionVisible && (
              <NativeSelectOption value={props.selected}>
                {t('Current workspace')} · {props.selected}
              </NativeSelectOption>
            )}
            {personalData?.workspace_id && (
              <NativeSelectOption value={personalData.workspace_id}>
                {t('Personal workspace')} · {personalData.name}
              </NativeSelectOption>
            )}
            {items.map((workspace) => (
              <NativeSelectOption key={workspace.id} value={workspace.id}>
                {workspace.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        {!personalData?.workspace_id && (
          <Button
            variant='outline'
            disabled={
              prepare.isPending || personal.query.data?.kind !== 'ready'
            }
            onClick={() => prepare.mutate()}
          >
            {t(
              prepare.isPending ? 'Preparing...' : 'Prepare personal workspace'
            )}
          </Button>
        )}
      </div>
      {prepare.isError && (
        <p role='alert' className='text-destructive text-sm'>
          {t(
            'The personal workspace could not be prepared. Retry to check or create it.'
          )}
        </p>
      )}
      {team.query.data && team.query.data.total > 20 && (
        <div className='max-w-md'>
          <p className='text-muted-foreground mb-2 text-xs'>
            {t('Browse more team workspaces')}
          </p>
          <DatasetPagination
            page={page}
            pageSize={20}
            total={team.query.data.total}
            compact
            onChange={(next) => setPage(next)}
          />
        </div>
      )}
    </section>
  )
}
