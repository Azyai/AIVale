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
import { CancelledError, useQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, KeyRound, RefreshCw } from 'lucide-react'
import { useCallback, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button, buttonVariants } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'

import { useAgentPageContext } from '../agents/queries'
import { isCurrentWorkspaceWriteSession } from '../lib/workspace-write-transport'
import { CredentialApiError, listCredentials } from './api'
import { CredentialEditor } from './editor'
import {
  credentialKindLabels,
  credentialKinds,
  credentialStatuses,
  credentialStatusLabels,
  type Credential,
  type CredentialAction,
  type CredentialSearch,
} from './schemas'
import { CredentialTable } from './table'

export function CredentialsPage(props: {
  workspaceId: string
  search: CredentialSearch
}) {
  const context = useAgentPageContext(props.workspaceId)
  return (
    <CredentialSession
      key={JSON.stringify([
        context.session?.userId,
        context.session?.sessionId,
        props.workspaceId,
      ])}
      {...props}
      context={context}
    />
  )
}
function CredentialSession(props: {
  workspaceId: string
  search: CredentialSearch
  context: ReturnType<typeof useAgentPageContext>
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const href = useLocation({ select: (location) => location.href })
  const context = props.context
  const session = context.session
  const [editor, setEditor] = useState<{
    mode: 'create' | CredentialAction
    credential?: Credential
  }>()
  const [notice, setNotice] = useState(false)
  const mayManage =
    context.detail?.effective_permissions.includes('credential:manage') === true
  const query = useQuery({
    queryKey: [
      'agent-platform',
      'credentials',
      session?.userId,
      session?.sessionId,
      props.workspaceId,
      props.search,
    ],
    enabled: Boolean(session && context.verified && mayManage),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    meta: { errorToast: false, errorRedirect: false },
    queryFn: async ({ signal }) => {
      if (
        !session ||
        signal.aborted ||
        !isCurrentWorkspaceWriteSession(session)
      ) {
        throw new CancelledError({ silent: true })
      }
      try {
        const data = await listCredentials(
          props.workspaceId,
          props.search,
          signal
        )
        if (signal.aborted || !isCurrentWorkspaceWriteSession(session)) {
          throw new CancelledError({ silent: true })
        }
        return data
      } catch (error) {
        if (signal.aborted || !isCurrentWorkspaceWriteSession(session)) {
          throw new CancelledError({ silent: true })
        }
        throw error
      }
    },
  })
  const denied =
    context.denied ||
    (context.verified && !mayManage) ||
    (query.error instanceof CredentialApiError &&
      [401, 403, 404].includes(query.error.status ?? 0))
  const verified = context.verified && mayManage && !denied
  const canWrite = verified && context.detail?.status === 'active'
  const data =
    verified &&
    query.fetchStatus === 'idle' &&
    query.isFetchedAfterMount &&
    !query.isError
      ? query.data
      : undefined
  const refresh = () => {
    void context.query.refetch()
    void query.refetch()
  }
  const changeSearch = (search: CredentialSearch) => {
    void navigate({
      to: '/agent-platform/w/$workspace_id/credentials',
      params: { workspace_id: props.workspaceId },
      search,
    })
  }
  const onAction = useCallback(
    (mode: CredentialAction, credential: Credential) => {
      setNotice(false)
      setEditor({ mode, credential })
    },
    []
  )
  let content: ReactNode
  if (denied) {
    content = (
      <EmptyState
        icon={KeyRound}
        title={t(
          session
            ? 'Credential management is unavailable'
            : 'Sign in to manage credentials'
        )}
        description={t(
          'Only workspace administrators can manage service credentials.'
        )}
        action={
          !session ? (
            <Link
              to='/sign-in'
              search={{ redirect: href }}
              className={buttonVariants({ variant: 'outline' })}
            >
              {t('Sign in')}
            </Link>
          ) : undefined
        }
      />
    )
  } else if (
    context.query.isError ||
    context.query.data?.kind === 'error' ||
    query.isError ||
    query.fetchStatus === 'paused'
  ) {
    content = (
      <ErrorState
        title={t('Unable to load credentials')}
        description={t(
          'Check your connection and workspace access, then try again.'
        )}
        onRetry={refresh}
      />
    )
  } else if (!data) {
    content = <LoadingState message={t('Loading credentials...')} />
  } else if (data.items.length === 0) {
    content = (
      <EmptyState
        icon={KeyRound}
        title={t('No credentials found')}
        description={t(
          'Add a service credential or change the filters. Saved secrets will never appear in this list.'
        )}
      />
    )
  } else {
    content = (
      <CredentialTable
        page={data}
        search={props.search}
        canWrite={canWrite}
        onSearchChange={changeSearch}
        onAction={onAction}
      />
    )
  }
  return (
    <section className='mt-7 min-w-0' aria-label={t('Credentials')}>
      <Link
        to='/agent-platform/w/$workspace_id'
        params={{ workspace_id: props.workspaceId }}
        search={{
          page: 1,
          page_size: 20,
          sort: 'created_at:desc,id:desc',
          q: '',
        }}
        className={buttonVariants({ variant: 'ghost', size: 'sm' })}
      >
        <ArrowLeft aria-hidden='true' />
        {t('Back to workspace')}
      </Link>
      <header className='mt-5 mb-6 flex flex-wrap items-start justify-between gap-4 border-b pb-6'>
        <div className='min-w-0'>
          <h2 className='text-2xl font-semibold'>{t('Credentials')}</h2>
          <p className='text-muted-foreground mt-2 max-w-prose text-sm'>
            {t(
              'Manage service secrets and the domains where they may be used.'
            )}
          </p>
          {context.detail && (
            <p className='text-muted-foreground mt-2 text-xs [overflow-wrap:anywhere]'>
              {context.detail.name}
            </p>
          )}
        </div>
        <div className='flex flex-wrap gap-2'>
          <Button
            variant='outline'
            disabled={!session || context.query.isFetching || query.isFetching}
            onClick={refresh}
          >
            <RefreshCw aria-hidden='true' />
            {t('Refresh')}
          </Button>
          {canWrite && (
            <Button
              onClick={() => {
                setNotice(false)
                setEditor({ mode: 'create' })
              }}
            >
              <KeyRound aria-hidden='true' />
              {t('Add credential')}
            </Button>
          )}
        </div>
      </header>
      {verified && (
        <div className='mb-6 flex flex-wrap items-end gap-4'>
          <Field className='w-full sm:w-56'>
            <FieldLabel htmlFor='credential-type-filter'>
              {t('Credential type')}
            </FieldLabel>
            <NativeSelect
              id='credential-type-filter'
              className='w-full'
              value={props.search.type}
              onChange={(event) =>
                changeSearch({
                  ...props.search,
                  type: event.target.value as CredentialSearch['type'],
                  page: 1,
                })
              }
            >
              <NativeSelectOption value=''>{t('All types')}</NativeSelectOption>
              {credentialKinds.map((kind) => (
                <NativeSelectOption key={kind} value={kind}>
                  {t(credentialKindLabels[kind])}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field className='w-full sm:w-40'>
            <FieldLabel htmlFor='credential-status-filter'>
              {t('Status')}
            </FieldLabel>
            <NativeSelect
              id='credential-status-filter'
              className='w-full'
              value={props.search.status}
              onChange={(event) =>
                changeSearch({
                  ...props.search,
                  status: event.target.value as CredentialSearch['status'],
                  page: 1,
                })
              }
            >
              <NativeSelectOption value=''>
                {t('All statuses')}
              </NativeSelectOption>
              {credentialStatuses.map((status) => (
                <NativeSelectOption key={status} value={status}>
                  {t(credentialStatusLabels[status])}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        </div>
      )}
      {notice && !denied && (
        <p role='status' className='mb-4 text-sm'>
          {t('Credential saved. The secret has been cleared from the form.')}
        </p>
      )}
      {verified && context.detail?.status === 'suspended' && (
        <p role='status' className='text-muted-foreground mb-4 text-sm'>
          {t(
            'This workspace is suspended. You can review and revoke existing credentials.'
          )}
        </p>
      )}
      {content}
      {!denied && session && editor && (
        <CredentialEditor
          key={`${editor.mode}:${editor.credential?.id ?? 'new'}`}
          {...editor}
          workspaceId={props.workspaceId}
          session={session}
          verified={verified && (editor.mode === 'revoke' || canWrite)}
          onClose={() => {
            setEditor(undefined)
            refresh()
          }}
          onSaved={() => {
            setEditor(undefined)
            setNotice(true)
            refresh()
          }}
          onAccessLost={() => {
            setEditor(undefined)
            refresh()
          }}
        />
      )}
    </section>
  )
}
