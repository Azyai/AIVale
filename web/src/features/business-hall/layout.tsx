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
import { Link, Outlet, useLocation } from '@tanstack/react-router'
import { ArrowLeft, ArrowUpRight, Building2 } from 'lucide-react'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { PublicLayout } from '@/components/layout'
import { LoadingState } from '@/components/loading-state'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { useAgentWorkspace } from '@/features/agent-platform/business-hall'
import { useAuthStore } from '@/stores/auth-store'

import { businessAreas, businessPaths } from './navigation'

export function BusinessWorkspaceLayout(props: { workspaceId: string }) {
  const session = useAuthStore((state) => state.auth.session?.sid)
  return (
    <BusinessWorkspaceGate
      key={`${session}:${props.workspaceId}`}
      workspaceId={props.workspaceId}
    />
  )
}

function BusinessWorkspaceGate(props: { workspaceId: string }) {
  const { t } = useTranslation()
  const path = useLocation({ select: (location) => location.pathname })
  const context = useAgentWorkspace(props.workspaceId)
  const query = context.query
  const retained = useRef(false)
  const ready =
    context.signedIn &&
    query.isFetchedAfterMount &&
    !query.isError &&
    query.fetchStatus !== 'paused' &&
    query.data?.kind === 'ready'
  const revoked =
    !context.signedIn ||
    !context.validId ||
    query.data?.kind === 'auth-required' ||
    query.data?.kind === 'unavailable'
  if (ready) retained.current = true
  if (revoked) retained.current = false
  const workspace =
    ready && query.data?.kind === 'ready' ? query.data.workspace : null
  const currentArea =
    businessAreas.find((area) => path.endsWith(`/${area.id}`))?.id ?? 'tasks'
  const failed =
    query.isError ||
    query.fetchStatus === 'paused' ||
    query.data?.kind === 'error'

  return (
    <PublicLayout showMainContainer={false}>
      <main
        id='content'
        className='min-h-svh w-full px-4 pt-24 pb-12 sm:px-8 lg:px-12 lg:pt-28 2xl:px-16'
      >
        <header className='border-b pb-5'>
          <div className='flex flex-wrap items-center justify-between gap-4'>
            <div className='min-w-0'>
              <Link
                to='/business'
                search={{ area: currentArea }}
                className='text-muted-foreground hover:text-foreground mb-3 inline-flex min-h-11 items-center gap-2 text-sm'
              >
                <ArrowLeft aria-hidden className='size-4' />
                {t('Switch workspace')}
              </Link>
              <h1 className='text-2xl font-semibold tracking-tight'>
                {t('Business Hall')}
              </h1>
              {workspace && (
                <div className='mt-3 flex min-w-0 flex-wrap items-center gap-2 text-sm'>
                  <Building2 aria-hidden className='size-4 shrink-0' />
                  <span className='max-w-full font-medium break-words'>
                    {workspace.name}
                  </span>
                  {workspace.status === 'suspended' && (
                    <Badge variant='outline'>{t('Suspended')}</Badge>
                  )}
                </div>
              )}
            </div>
            {ready && (
              <Link
                to='/agent-platform/w/$workspace_id/agents'
                params={{ workspace_id: props.workspaceId }}
                className={buttonVariants({
                  variant: 'outline',
                  className: 'min-h-11',
                })}
              >
                {t('Open workbench')}
                <ArrowUpRight aria-hidden className='size-4' />
              </Link>
            )}
          </div>
          <nav
            className='mt-5 flex flex-wrap gap-1'
            aria-label={t('Business Hall areas')}
          >
            {businessAreas.map((area) => (
              <Link
                key={area.id}
                to={businessPaths[area.id]}
                params={{ workspace_id: props.workspaceId }}
                aria-current={currentArea === area.id ? 'page' : undefined}
                className={buttonVariants({
                  variant: currentArea === area.id ? 'secondary' : 'ghost',
                  className: 'min-h-11',
                })}
              >
                {t(area.title)}
              </Link>
            ))}
          </nav>
        </header>
        <div className='min-w-0 pt-6'>
          {revoked && (
            <EmptyState
              title={t('Workspace unavailable')}
              description={t('Choose a workspace you can access.')}
              action={
                <Link
                  to='/business'
                  search={{ area: currentArea }}
                  className={buttonVariants({ variant: 'outline' })}
                >
                  {t('Choose a workspace')}
                </Link>
              }
            />
          )}
          {!revoked && failed && (
            <ErrorState
              title={t('Unable to verify workspace access')}
              description={t(
                'Your draft is preserved. Reconnect and retry to continue.'
              )}
              onRetry={() => void query.refetch()}
            />
          )}
          {!revoked && !failed && !ready && (
            <LoadingState message={t('Loading workspace...')} />
          )}
          {(ready || retained.current) && (
            <div hidden={!ready} inert={!ready}>
              <Outlet key={props.workspaceId} />
            </div>
          )}
        </div>
      </main>
    </PublicLayout>
  )
}
