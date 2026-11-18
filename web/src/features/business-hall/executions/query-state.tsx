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
import { FolderLock } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'

export function ExecutionAccessState() {
  const { t } = useTranslation()
  return (
    <EmptyState
      icon={FolderLock}
      title={t('Run access is unavailable')}
      description={t(
        'This run may not exist, or your permissions may have changed.'
      )}
    />
  )
}
export function ExecutionQueryState(props: {
  failed: boolean
  onRetry: () => void
}) {
  const { t } = useTranslation()
  if (props.failed) {
    return (
      <ErrorState
        title={t('Unable to load run history')}
        description={t('Check your connection and try again.')}
        onRetry={props.onRetry}
      />
    )
  }
  return <LoadingState message={t('Loading run history...')} />
}
