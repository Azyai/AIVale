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
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Database } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { PublicLayout, ProductSiteHeader } from '@/components/layout'
import { LoadingState } from '@/components/loading-state'
import type { WorkspaceWriteSession } from '@/features/agent-platform/lib/workspace-write-transport'
import { useAgentWorkspace } from '@/features/agent-platform/queries'
import { PRODUCTS } from '@/features/platform-catalog'
import { useAuthStore } from '@/stores/auth-store'

import { listDatasets } from './api'
import { DatasetDelete } from './components/dataset-delete'
import { DatasetDetail } from './components/dataset-detail'
import { DatasetEditor } from './components/dataset-editor'
import { DatasetExamples } from './components/dataset-examples'
import { DatasetList } from './components/dataset-list'
import { WorkspacePicker } from './components/workspace-picker'
import { useDatasetQuery } from './queries'
import type { Dataset, DatasetSearch } from './schemas'

const product = PRODUCTS.find((candidate) => candidate.id === 'datasets')

export function DatasetCenter(props: { search: DatasetSearch }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const userId = useAuthStore((state) => state.auth.user?.id)
  const sessionId = useAuthStore((state) => state.auth.session?.sid)
  const token = useAuthStore((state) => Boolean(state.auth.accessToken))
  const session =
    userId != null && sessionId && token ? { userId, sessionId } : undefined
  const changeSearch = (search: DatasetSearch) => {
    void navigate({ to: '/dataset-center', search })
  }
  return (
    <div className='[--primary-foreground:var(--background)] [--primary:var(--foreground)]'>
      <PublicLayout
        header={
          product ? (
            <ProductSiteHeader product={product} variant='console' />
          ) : undefined
        }
      >
        <div className='mx-auto max-w-6xl space-y-7 pb-12'>
          <header className='space-y-3'>
            <h1 className='text-3xl font-semibold tracking-tight'>
              {t('Datasets')}
            </h1>
            <p className='text-muted-foreground max-w-3xl text-sm leading-6'>
              {t(
                'Manage text data assets in your workspace. Keep source files, immutable versions, and a preview together.'
              )}
            </p>
          </header>
          {session ? (
            <DatasetSession
              key={`${session.userId}:${session.sessionId}`}
              session={session}
              search={props.search}
              onSearch={changeSearch}
            />
          ) : (
            <EmptyState
              icon={Database}
              title={t('Sign in to manage datasets')}
            />
          )}
        </div>
      </PublicLayout>
    </div>
  )
}

function DatasetSession(props: {
  session: WorkspaceWriteSession
  search: DatasetSearch
  onSearch: (search: DatasetSearch) => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <WorkspacePicker
        session={props.session}
        selected={props.search.workspace_id}
        onSelect={(workspace_id) =>
          props.onSearch({
            ...props.search,
            workspace_id,
            dataset_id: undefined,
            version_id: undefined,
            page: 1,
            q: '',
          })
        }
      />
      {props.search.workspace_id ? (
        <DatasetWorkspace
          key={props.search.workspace_id}
          workspaceId={props.search.workspace_id}
          session={props.session}
          search={props.search}
          onSearch={props.onSearch}
        />
      ) : (
        <EmptyState
          icon={Database}
          title={t('Choose a workspace for your datasets')}
          description={t(
            'Use your personal workspace or an existing team workspace. Data stays within the selected workspace.'
          )}
        />
      )}
    </>
  )
}

function DatasetWorkspace(props: {
  workspaceId: string
  session: WorkspaceWriteSession
  search: DatasetSearch
  onSearch: (search: DatasetSearch) => void
}) {
  const { t } = useTranslation()
  const context = useAgentWorkspace(props.workspaceId)
  const ready =
    context.query.isFetchedAfterMount &&
    context.query.data?.kind === 'ready' &&
    context.query.fetchStatus !== 'paused'
  const detail =
    context.query.data?.kind === 'ready'
      ? context.query.data.workspace
      : undefined
  const canWrite =
    ready &&
    detail?.status === 'active' &&
    detail.effective_permissions.includes('agent:write') === true
  const failed =
    context.query.isError ||
    context.query.data?.kind === 'error' ||
    context.query.fetchStatus === 'paused'
  const denied =
    context.query.data?.kind === 'unavailable' ||
    context.query.data?.kind === 'auth-required'
  return (
    <>
      {failed && (
        <ErrorState
          title={t('Unable to verify workspace access')}
          description={t(
            'Your entries are kept. Refresh workspace access to continue.'
          )}
          onRetry={() => void context.query.refetch()}
        />
      )}
      {denied && (
        <EmptyState
          icon={Database}
          title={t('Workspace unavailable')}
          description={t(
            'Choose another workspace or ask its administrator for access.'
          )}
        />
      )}
      {!ready && !failed && !denied && (
        <LoadingState message={t('Checking workspace access...')} />
      )}
      <div hidden={!ready}>
        <DatasetWorkspaceContent
          {...props}
          verified={ready}
          canWrite={canWrite}
        />
      </div>
    </>
  )
}

function DatasetWorkspaceContent(props: {
  workspaceId: string
  session: WorkspaceWriteSession
  search: DatasetSearch
  onSearch: (search: DatasetSearch) => void
  verified: boolean
  canWrite: boolean
}) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [editor, setEditor] = useState<{
    kind: 'create' | 'edit' | 'delete'
    dataset?: Dataset
  }>()
  const query = useDatasetQuery(
    [
      props.workspaceId,
      'list',
      props.search.page,
      props.search.page_size,
      props.search.q,
    ],
    props.session,
    props.verified && !props.search.dataset_id,
    (signal) => listDatasets(props.workspaceId, props.search, signal)
  )
  const refresh = () => {
    void client.invalidateQueries({
      queryKey: [
        'datasets',
        props.session.userId,
        props.session.sessionId,
        props.workspaceId,
      ],
    })
  }
  const saved = (dataset: Dataset) => {
    setEditor(undefined)
    refresh()
    props.onSearch({
      ...props.search,
      dataset_id: dataset.id,
      version_id: undefined,
    })
  }
  const datasetId = props.search.dataset_id
  return (
    <div className='space-y-6'>
      {!props.canWrite && props.verified && (
        <p className='text-muted-foreground rounded-lg border px-4 py-3 text-sm'>
          {t(
            'Read-only workspace. You can preview versions and download source files.'
          )}
        </p>
      )}
      {datasetId ? (
        <DatasetDetail
          key={datasetId}
          workspaceId={props.workspaceId}
          datasetId={datasetId}
          versionId={props.search.version_id}
          session={props.session}
          verified={props.verified}
          canWrite={props.canWrite}
          onBack={() =>
            props.onSearch({
              ...props.search,
              dataset_id: undefined,
              version_id: undefined,
            })
          }
          onEdit={(dataset) => setEditor({ kind: 'edit', dataset })}
          onDelete={(dataset) => setEditor({ kind: 'delete', dataset })}
          onVersion={(version_id) =>
            props.onSearch({ ...props.search, version_id })
          }
          onUploaded={(version) => {
            refresh()
            props.onSearch({ ...props.search, version_id: version.id })
          }}
        />
      ) : (
        <>
          <DatasetList
            key={props.search.q}
            page={query.data}
            search={props.search}
            loading={!query.isFetchedAfterMount}
            failed={query.isError || query.fetchStatus === 'paused'}
            canWrite={props.canWrite}
            onSearch={props.onSearch}
            onRetry={() => void query.refetch()}
            onCreate={() => setEditor({ kind: 'create' })}
            onOpen={(dataset) =>
              props.onSearch({
                ...props.search,
                dataset_id: dataset.id,
                version_id: undefined,
              })
            }
            onEdit={(dataset) => setEditor({ kind: 'edit', dataset })}
            onDelete={(dataset) => setEditor({ kind: 'delete', dataset })}
          />
          <DatasetExamples
            key={`${props.workspaceId}:${props.session.userId}:${props.session.sessionId}`}
            workspaceId={props.workspaceId}
            session={props.session}
            canWrite={props.canWrite}
            onImported={(dataset, version) => {
              refresh()
              props.onSearch({
                ...props.search,
                dataset_id: dataset.id,
                version_id: version.id,
              })
            }}
          />
        </>
      )}
      {editor && editor.kind !== 'delete' && (
        <DatasetEditor
          visible={props.verified}
          key={`${editor.kind}:${editor.dataset?.id ?? ''}`}
          workspaceId={props.workspaceId}
          dataset={editor.dataset}
          session={props.session}
          canWrite={props.canWrite}
          onClose={() => setEditor(undefined)}
          onSaved={saved}
        />
      )}
      {editor?.kind === 'delete' && editor.dataset && (
        <DatasetDelete
          visible={props.verified}
          workspaceId={props.workspaceId}
          dataset={editor.dataset}
          session={props.session}
          canWrite={props.canWrite}
          onClose={() => setEditor(undefined)}
          onDeleted={() => {
            setEditor(undefined)
            refresh()
            props.onSearch({
              ...props.search,
              dataset_id: undefined,
              version_id: undefined,
            })
          }}
        />
      )}
    </div>
  )
}
