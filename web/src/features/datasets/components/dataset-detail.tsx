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
import { ArrowLeft, Database, Pencil, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import type { WorkspaceWriteSession } from '@/features/agent-platform/lib/workspace-write-transport'

import { getDataset, listDatasetVersions } from '../api'
import { useDatasetQuery } from '../queries'
import type { Dataset, DatasetVersion } from '../schemas'
import { DatasetUpload } from './dataset-upload'
import { VersionPreview } from './version-preview'

export function DatasetDetail(props: {
  workspaceId: string
  datasetId: string
  versionId?: string
  session: WorkspaceWriteSession
  verified: boolean
  canWrite: boolean
  onBack: () => void
  onEdit: (dataset: Dataset) => void
  onDelete: (dataset: Dataset) => void
  onVersion: (versionId: string) => void
  onUploaded: (version: DatasetVersion) => void
}) {
  const { t } = useTranslation()
  const detail = useDatasetQuery(
    [props.workspaceId, props.datasetId],
    props.session,
    props.verified,
    (signal) => getDataset(props.workspaceId, props.datasetId, signal)
  )
  const versions = useDatasetQuery(
    [props.workspaceId, props.datasetId, 'versions'],
    props.session,
    props.verified,
    (signal) => listDatasetVersions(props.workspaceId, props.datasetId, signal)
  )
  const dataset = detail.isFetchedAfterMount ? detail.data : undefined
  const versionList =
    props.verified && versions.isFetchedAfterMount && !versions.isError
      ? versions.data
      : undefined
  const selected = props.versionId ?? dataset?.latest_version_id ?? undefined
  const failed = detail.isError || detail.fetchStatus === 'paused'
  if (failed && !dataset) {
    return (
      <ErrorState
        title={t('Unable to load the dataset')}
        onRetry={() => void detail.refetch()}
        action={
          <Button variant='ghost' onClick={props.onBack}>
            {t('Back to datasets')}
          </Button>
        }
      />
    )
  }
  if (!dataset) return <LoadingState message={t('Loading dataset...')} />
  return (
    <>
      {failed && (
        <ErrorState
          title={t('Unable to load the dataset')}
          onRetry={() => void detail.refetch()}
        />
      )}
      <section className='space-y-6' hidden={failed || !props.verified}>
        <Button variant='ghost' className='-ml-2' onClick={props.onBack}>
          <ArrowLeft aria-hidden='true' />
          {t('Back to datasets')}
        </Button>
        <div className='flex flex-wrap items-start justify-between gap-4'>
          <div className='min-w-0 flex-1'>
            <h2 className='text-2xl font-semibold [overflow-wrap:anywhere]'>
              {dataset.name}
            </h2>
            <p className='text-muted-foreground mt-2 max-w-3xl text-sm [overflow-wrap:anywhere] whitespace-pre-wrap'>
              {dataset.description || t('No description')}
            </p>
            <p className='text-muted-foreground mt-3 text-xs'>
              {t('Purpose')}:{' '}
              {t(
                {
                  general: 'General',
                  evaluation: 'Evaluation',
                  retrieval: 'Retrieval',
                }[dataset.purpose]
              )}{' '}
              · {t('{{count}} versions', { count: dataset.version_count })}
            </p>
          </div>
          <div className='flex gap-2'>
            <Button
              variant='outline'
              disabled={!props.canWrite}
              onClick={() => props.onEdit(dataset)}
            >
              <Pencil aria-hidden='true' />
              {t('Edit')}
            </Button>
            <Button
              variant='outline'
              disabled={!props.canWrite}
              onClick={() => props.onDelete(dataset)}
            >
              <Trash2 aria-hidden='true' />
              {t('Delete')}
            </Button>
          </div>
        </div>
        <DatasetUpload
          workspaceId={props.workspaceId}
          datasetId={dataset.id}
          revision={dataset.revision}
          session={props.session}
          canWrite={props.canWrite && !failed}
          onUploaded={props.onUploaded}
          onRevisionConflict={() => void detail.refetch()}
        />
        <div className='space-y-5 rounded-xl border p-4 sm:p-5'>
          <h3 className='text-lg font-semibold'>{t('Immutable versions')}</h3>
          {versions.isError || versions.fetchStatus === 'paused' ? (
            <ErrorState
              title={t('Unable to load dataset versions')}
              onRetry={() => void versions.refetch()}
            />
          ) : (
            <>
              {!versionList && (
                <LoadingState message={t('Loading versions...')} />
              )}
              {versionList?.items.length === 0 && (
                <EmptyState
                  icon={Database}
                  title={t('No versions yet')}
                  description={t(
                    'Upload a file to create the first immutable version.'
                  )}
                />
              )}
              {versionList && versionList.items.length > 0 && (
                <>
                  <Field className='max-w-xl'>
                    <FieldLabel htmlFor='dataset-version'>
                      {t('Version')}
                    </FieldLabel>
                    <NativeSelect
                      id='dataset-version'
                      value={selected ?? ''}
                      onChange={(event) =>
                        props.onVersion(event.currentTarget.value)
                      }
                    >
                      {selected &&
                        !versionList.items.some(
                          (version) => version.id === selected
                        ) && (
                          <NativeSelectOption value={selected}>
                            {t('Selected version')} · {selected}
                          </NativeSelectOption>
                        )}
                      {versionList.items.map((version) => (
                        <NativeSelectOption key={version.id} value={version.id}>
                          {t('Version {{version}}', {
                            version: version.version,
                          })}{' '}
                          · {version.filename}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                  {selected && (
                    <VersionPreview
                      key={selected}
                      workspaceId={props.workspaceId}
                      datasetId={props.datasetId}
                      versionId={selected}
                      session={props.session}
                      verified={props.verified}
                    />
                  )}
                </>
              )}
            </>
          )}
        </div>
      </section>
    </>
  )
}
