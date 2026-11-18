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
import { useMutation } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { StaticDataTable } from '@/components/data-table'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import {
  isCurrentWorkspaceWriteSession,
  type WorkspaceWriteSession,
} from '@/features/agent-platform/lib/workspace-write-transport'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'

import { downloadDatasetVersion, getDatasetVersion } from '../api'
import { useDatasetQuery } from '../queries'

export function VersionPreview(props: {
  workspaceId: string
  datasetId: string
  versionId: string
  session: WorkspaceWriteSession
  verified: boolean
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const query = useDatasetQuery(
    [props.workspaceId, props.datasetId, 'version', props.versionId],
    props.session,
    props.verified,
    (signal) =>
      getDatasetVersion(
        props.workspaceId,
        props.datasetId,
        props.versionId,
        signal
      )
  )
  const version =
    !query.isError && query.isFetchedAfterMount && props.verified
      ? query.data
      : undefined
  const download = useMutation({
    mutationFn: async () => {
      if (
        !version ||
        !props.verified ||
        !isCurrentWorkspaceWriteSession(props.session)
      ) {
        return
      }
      const blob = await downloadDatasetVersion(
        props.workspaceId,
        props.datasetId,
        props.versionId
      )
      if (!isCurrentWorkspaceWriteSession(props.session)) return
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = version.filename
      anchor.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    },
    onError: (error) =>
      handleServerError(error, t('Unable to download the original file')),
  })
  if (query.isError || query.fetchStatus === 'paused') {
    return (
      <ErrorState
        title={t('Unable to load this version')}
        onRetry={() => void query.refetch()}
      />
    )
  }
  if (!version) {
    return <LoadingState message={t('Loading version preview...')} />
  }
  return (
    <section aria-label={t('Version preview')} className='min-w-0 space-y-4'>
      <div className='flex flex-wrap items-start justify-between gap-3'>
        <div className='min-w-0'>
          <h3 className='font-semibold [overflow-wrap:anywhere]'>
            {version.filename}
          </h3>
          <p className='text-muted-foreground mt-1 text-sm'>
            {t('Version {{version}}', { version: version.version })} ·{' '}
            {t('{{count}} rows', { count: version.row_count })} ·{' '}
            {formatNumber(version.size_bytes, locale)} {t('bytes')}
          </p>
        </div>
        <Button
          variant='outline'
          disabled={download.isPending || !props.verified}
          onClick={() => download.mutate()}
        >
          <Download aria-hidden='true' />
          {t('Download original')}
        </Button>
      </div>
      <dl className='text-sm'>
        <dt className='text-muted-foreground'>SHA-256</dt>
        <dd className='mt-1 font-mono text-xs break-all'>{version.sha256}</dd>
      </dl>
      <div>
        <h4 className='mb-3 text-sm font-medium'>
          {t('Preview · first 20 rows')}
        </h4>
        <StaticDataTable<string[]>
          data={version.preview}
          columns={version.columns.map((column, index) => ({
            id: column,
            header: column,
            cell: (row) => (
              <span className='block max-w-lg text-sm [overflow-wrap:anywhere] whitespace-pre-wrap'>
                {row[index]}
              </span>
            ),
          }))}
          tableProps={{ 'aria-label': t('Dataset rows') }}
        />
      </div>
    </section>
  )
}
