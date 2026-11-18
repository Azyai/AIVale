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
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ErrorState } from '@/components/error-state'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { canManageSites } from '@/features/sites/access'
import { getMainSiteBrand, updateMainSiteBrand, type MainSiteBrand } from '@/features/sites/api'
import { BrandImageField } from '@/features/sites/brand-image-field'
import { handleServerError } from '@/lib/handle-server-error'
import { STATUS_QUERY_KEY } from '@/lib/status-query'
import { useAuthStore } from '@/stores/auth-store'
import { useSystemConfigStore } from '@/stores/system-config-store'

type LogoEdit = { base: MainSiteBrand; file: File | null }
type EditorProps = { onDirtyChange: (dirty: boolean) => void }

export function MainSiteLogoEditor(props: EditorProps) {
  const user = useAuthStore((s) => s.auth.user)
  const siteId = useSystemConfigStore((s) => s.config.siteId ?? 0)
  if (!user || !canManageSites(user.role, siteId)) return null
  return <LogoForm key={user.id} userId={user.id} onDirtyChange={props.onDirtyChange} />
}

function LogoForm(props: EditorProps & { userId: number }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const key = ['main-site-brand', props.userId] as const
  const query = useQuery({ queryKey: key, queryFn: ({ signal }) => getMainSiteBrand(signal), retry: false })
  const [edit, setEdit] = useState<LogoEdit | null>(null)
  const [checking, setChecking] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [reloading, setReloading] = useState(false)
  const { onDirtyChange } = props
  const dirty = !!edit
  useEffect(() => {
    onDirtyChange(dirty)
    return () => onDirtyChange(false)
  }, [dirty, onDirtyChange])
  const mutation = useMutation({
    mutationFn: (draft: LogoEdit) => updateMainSiteBrand(draft.base, draft.file),
    retry: false,
    onSuccess: async (saved) => {
      await client.cancelQueries({ queryKey: key })
      client.setQueryData(key, saved)
      setEdit(null)
      setConflict(false)
      void client.invalidateQueries({ queryKey: STATUS_QUERY_KEY })
      void client.invalidateQueries({ queryKey: ['system-options'] })
      toast.success(t('Main site logo saved'))
    },
    onError: (error) => {
      if (isAxiosError(error) && error.response?.status === 409) setConflict(true)
      handleServerError(error, t('Unable to save site branding'))
    },
  })

  async function reload() {
    setReloading(true)
    try {
      const { data } = await query.refetch({ throwOnError: true })
      if (!data) return
      setEdit((draft) => draft && { ...draft, base: data })
      setConflict(false)
    } catch (error) {
      handleServerError(error)
    } finally {
      setReloading(false)
    }
  }

  const base = edit?.base ?? query.data
  if (!base) {
    if (query.isError) return <ErrorState title={t('Unable to load the main site logo')} onRetry={() => void query.refetch()} className='min-h-24' />
    return <Skeleton aria-label={t('Main site logo')} className='h-24 max-w-xl' />
  }
  const busy = checking || reloading || mutation.isPending
  return <div className='mb-2 max-w-xl space-y-3 border-b pb-6'>
    <BrandImageField kind='logo' label={t('Main site logo')} published={base.logo} draft={edit?.file} disabled={busy} onCheckingChange={setChecking} onChange={(file) => setEdit(file === undefined ? null : { base, file })} />
    {conflict && <Alert><AlertDescription>
      <p>{t('The published logo changed. Reload it to compare with your selection before saving again.')}</p>
      <Button type='button' variant='outline' size='sm' disabled={busy} onClick={() => void reload()}>{t('Reload latest branding')}</Button>
    </AlertDescription></Alert>}
    <Button type='button' size='sm' disabled={!edit || busy || conflict} onClick={() => { if (edit) mutation.mutate(edit) }}>{mutation.isPending ? t('Saving...') : t('Save main site logo')}</Button>
  </div>
}
