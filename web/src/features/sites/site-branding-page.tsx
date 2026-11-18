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
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/error-state'
import { SectionPageLayout } from '@/components/layout'
import { Skeleton } from '@/components/ui/skeleton'
import { STATUS_QUERY_KEY } from '@/lib/status-query'

import { useSiteAccess } from './access'
import { getCurrentSite, updateCurrentSiteBrand } from './api'
import { SiteBrandForm } from './site-brand-form'

export function SiteBrandingPage() {
  const { t } = useTranslation()
  const client = useQueryClient()
  const { query, canManageBrand } = useSiteAccess()
  let content = <ErrorState title={t('Access denied')} />
  if (query.isPending) content = <Skeleton className='h-72 w-full' />
  else if (query.isError) {
    content = <ErrorState onRetry={() => void query.refetch()} />
  } else if (canManageBrand && query.data) {
    content = (
      <>
        <p className='text-muted-foreground text-sm break-all'>
          {query.data.domain}
        </p>
        <SiteBrandForm
          key={query.data.id}
          site={query.data}
          onReload={getCurrentSite}
          onSave={(values, revision) =>
            updateCurrentSiteBrand(revision, values.brand)
          }
          onSaved={() => {
            void client.invalidateQueries({ queryKey: ['current-site'] })
            void client.invalidateQueries({ queryKey: STATUS_QUERY_KEY })
          }}
        />
      </>
    )
  }
  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t('Site branding')}</SectionPageLayout.Title>
      <SectionPageLayout.Content>
        <div className='mx-auto w-full max-w-5xl space-y-5 p-3 sm:p-6'>
          {content}
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
