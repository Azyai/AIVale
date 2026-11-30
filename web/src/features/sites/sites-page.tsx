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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import {
  StaticDataTable,
  type StaticDataTableColumn,
} from '@/components/data-table'
import { Dialog } from '@/components/dialog'
import { ErrorState } from '@/components/error-state'
import { SectionPageLayout } from '@/components/layout'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { handleServerError } from '@/lib/handle-server-error'
import { useAuthStore } from '@/stores/auth-store'

import { useSiteAccess } from './access'
import { getSites, updateSite } from './api'
import { CreateSiteDialog } from './create-site-dialog'
import { SiteBrandForm } from './site-brand-form'
import type { Site } from './types'

export function SitesPage() {
  const { t } = useTranslation()
  const client = useQueryClient()
  const userId = useAuthStore((state) => state.auth.user?.id)
  const { canManageSites } = useSiteAccess()
  const [page, setPage] = useState(1)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<Site | null>(null)
  const [editingDirty, setEditingDirty] = useState(false)
  const [editingBusy, setEditingBusy] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [changingStatus, setChangingStatus] = useState<Site | null>(null)
  const query = useQuery({
    queryKey: ['sites', userId, page],
    queryFn: () => getSites(page),
    enabled: canManageSites,
  })
  const statusMutation = useMutation({
    mutationFn: (site: Site) =>
      updateSite(site.id, {
        expected_revision: site.revision,
        status: site.status === 'enabled' ? 'disabled' : 'enabled',
      }),
    onSuccess: () => {
      setChangingStatus(null)
      toast.success(t('Site status updated'))
      void client.invalidateQueries({ queryKey: ['sites'] })
    },
    onError: (error) => {
      handleServerError(error)
      if (isAxiosError(error) && error.response?.status === 409) {
        setChangingStatus(null)
        void client.invalidateQueries({ queryKey: ['sites'] })
      }
    },
  })
  const columns: StaticDataTableColumn<Site>[] = [
    {
      id: 'name',
      header: t('Site name'),
      cellClassName: 'min-w-44',
      cell: (site) => (
        <div className='space-y-1'>
          <span className='font-medium'>{site.name}</span>
          <p className='text-muted-foreground text-xs'>
            {site.brand.system_name}
          </p>
        </div>
      ),
    },
    {
      id: 'domain',
      header: t('Site domain'),
      cellClassName: 'min-w-48',
      cell: (site) => site.domain,
    },
    {
      id: 'admin',
      header: t('Administrator'),
      cell: (site) => `#${site.admin_user_id}`,
    },
    {
      id: 'status',
      header: t('Status'),
      cell: (site) => (
        <Badge variant={site.status === 'enabled' ? 'secondary' : 'outline'}>
          {site.status === 'enabled' ? t('Enabled') : t('Disabled')}
        </Badge>
      ),
    },
    {
      id: 'actions',
      header: t('Actions'),
      cellClassName: 'min-w-48',
      cell: (site) => (
        <div className='flex gap-2'>
          <Button
            size='sm'
            variant='outline'
            onClick={() => setEditing(site)}
            aria-label={t('Edit site {{name}}', { name: site.name })}
          >
            {t('Edit')}
          </Button>
          <Button
            size='sm'
            variant='ghost'
            onClick={() => setChangingStatus(site)}
          >
            {site.status === 'enabled' ? t('Disable') : t('Enable')}
          </Button>
        </div>
      ),
    },
  ]

  let listContent = (
    <>
      <StaticDataTable
        columns={columns}
        data={query.data?.items ?? []}
        getRowKey={(site) => site.id}
        emptyContent={t(
          'No managed sites yet. Create a site to onboard a partner organization.'
        )}
      />
      <nav
        className='flex items-center justify-end gap-3'
        aria-label={t('Pagination')}
      >
        <Button
          variant='outline'
          size='sm'
          disabled={page <= 1}
          onClick={() => setPage(page - 1)}
        >
          {t('Previous')}
        </Button>
        <span className='text-muted-foreground text-sm'>
          {page} / {Math.max(1, Math.ceil((query.data?.total ?? 0) / 20))}
        </span>
        <Button
          variant='outline'
          size='sm'
          disabled={page * 20 >= (query.data?.total ?? 0)}
          onClick={() => setPage(page + 1)}
        >
          {t('Next')}
        </Button>
      </nav>
    </>
  )
  if (query.isPending) listContent = <Skeleton className='h-64 w-full' />
  else if (query.isError) {
    listContent = <ErrorState onRetry={() => void query.refetch()} />
  }

  if (!canManageSites) return <ErrorState title={t('Access denied')} />
  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t('Managed sites')}</SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        <Button onClick={() => setCreating(true)}>{t('Create site')}</Button>
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <div className='space-y-5 p-3 sm:p-4'>
          <p className='text-muted-foreground max-w-3xl text-sm'>
            {t(
              'Open partner sites on dedicated domains. All sites use the main platform models, account hierarchy and usage billing.'
            )}
          </p>
          {listContent}
        </div>
        {creating && (
          <CreateSiteDialog
            onClose={() => setCreating(false)}
            onCreated={(site) => {
              setPage(1)
              setEditing(site)
              void client.invalidateQueries({ queryKey: ['sites'] })
            }}
          />
        )}
        {editing && (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open && !editingBusy) {
                if (editingDirty) setDiscarding(true)
                else setEditing(null)
              }
            }}
            title={t('Edit site {{name}}', { name: editing.name })}
            description={editing.domain}
            contentClassName='sm:max-w-4xl'
          >
            <SiteBrandForm
              key={editing.id}
              site={editing}
              editName
              editDomain
              editPageVisibility
              onDirtyChange={setEditingDirty}
              onBusyChange={setEditingBusy}
              onReload={async () => {
                const latest = (await getSites(page)).items.find(
                  (site) => site.id === editing.id
                )
                if (!latest) throw new Error(t('Site not found'))
                return latest
              }}
              onSave={(values, revision, files) =>
                updateSite(
                  editing.id,
                  {
                    expected_revision: revision,
                    ...values,
                  },
                  files
                )
              }
              onSaved={(saved) => {
                setEditing(saved)
                void client.invalidateQueries({ queryKey: ['sites'] })
              }}
            />
          </Dialog>
        )}
        <ConfirmDialog
          open={discarding}
          onOpenChange={setDiscarding}
          title={t('Unsaved changes')}
          desc={t('You have unsaved changes. Are you sure you want to leave?')}
          confirmText={t('Leave')}
          cancelBtnText={t('Stay')}
          destructive
          handleConfirm={() => {
            setDiscarding(false)
            setEditing(null)
          }}
        />
        <ConfirmDialog
          open={!!changingStatus}
          onOpenChange={(open) => {
            if (!open && !statusMutation.isPending) setChangingStatus(null)
          }}
          title={
            changingStatus?.status === 'enabled'
              ? t('Disable site')
              : t('Enable site')
          }
          desc={
            <p className='break-words'>
              {changingStatus?.domain}
              <br />
              {changingStatus?.status === 'enabled'
                ? t(
                    'This domain will stop accepting access and new requests. Existing accounts, wallet balances and records will be preserved.'
                  )
                : t('This domain will become available to its users again.')}
            </p>
          }
          destructive={changingStatus?.status === 'enabled'}
          confirmText={
            changingStatus?.status === 'enabled'
              ? t('Disable site')
              : t('Enable site')
          }
          isLoading={statusMutation.isPending}
          handleConfirm={() => {
            if (changingStatus) statusMutation.mutate(changingStatus)
          }}
        />
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
