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
import { LockKeyhole, MessagesSquare } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { ProfileDropdown } from '@/components/profile-dropdown'
import { SkipToMain } from '@/components/skip-to-main'
import { ThemeSwitch } from '@/components/theme-switch'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar'
import { useAuthStore } from '@/stores/auth-store'

import {
  isAgentPlatformAvailable,
  useAgentPlatformCapabilities,
} from '../queries'
import { AgentPlatformSidebar } from './agent-platform-sidebar'
import { AgentRuntimeSettingsLink } from './agent-runtime-settings-link'
import { StudioWorkspacePicker } from './studio-workspace-picker'

import '../studio.css'

export function AgentPlatformLayout() {
  const { t } = useTranslation()
  const capabilities = useAgentPlatformCapabilities()
  const available = isAgentPlatformAvailable(capabilities)
  const href = useLocation({ select: (location) => location.href })
  const historicalRunView = useLocation({
    select: (location) =>
      /^\/agent-platform\/w\/[1-9][0-9]{0,18}\/runs(?:\/[1-9][0-9]{0,18})?\/?$/.test(
        location.pathname
      ),
  })
  const session = useAuthStore((state) => {
    const auth = state.auth
    return auth.accessToken && auth.user && auth.session?.sid
      ? `${auth.user.id}:${auth.session.sid}`
      : null
  })
  // A failed public availability refresh must hide the workbench without
  // discarding unsaved forms. Explicit disablement or identity loss unmounts it.
  const retainOutlet =
    session !== null &&
    capabilities.isFetchedAfterMount &&
    capabilities.data?.enabled === true
  let content: ReactNode
  if (!session && !historicalRunView) {
    content = (
      <EmptyState
        icon={LockKeyhole}
        title={t('Sign in to the workbench')}
        action={
          <Link
            to='/sign-in'
            search={{ redirect: href }}
            className={buttonVariants({ variant: 'outline' })}
          >
            {t('Sign in')}
          </Link>
        }
      />
    )
  } else if (historicalRunView) {
    // Historical Run APIs authorize independently of creation availability.
    content = null
  } else if (capabilities.isError || capabilities.fetchStatus === 'paused') {
    content = (
      <div role='alert'>
        <ErrorState
          title={t('Unable to check agent workbench availability')}
          description={t('Check your connection and try again.')}
          onRetry={() => void capabilities.refetch()}
        />
      </div>
    )
  } else if (capabilities.isPending || !capabilities.isFetchedAfterMount) {
    content = (
      <div role='status' aria-live='polite'>
        <LoadingState message={t('Checking agent workbench availability...')} />
      </div>
    )
  } else if (available) {
    content = null
  } else {
    content = (
      <EmptyState
        icon={LockKeyhole}
        title={t('Agent workbench is unavailable')}
        description={t(
          'The agent workbench has not been enabled. Contact your administrator for access.'
        )}
        action={
          <div className='flex flex-wrap justify-center gap-2'>
            <AgentRuntimeSettingsLink />
            <Button
              variant='outline'
              disabled={capabilities.isFetching}
              onClick={() => void capabilities.refetch()}
            >
              {t('Check availability')}
            </Button>
          </div>
        }
      />
    )
  }

  return (
    <SidebarProvider defaultOpen className='agent-studio'>
      <SkipToMain />
      <div className='flex min-h-screen w-full flex-1'>
        {available && <AgentPlatformSidebar />}
        <SidebarInset
          id='content'
          tabIndex={-1}
          className='studio-inset @container/content min-w-0'
        >
          <header className='studio-topbar gap-2'>
            <div className='flex min-w-0 items-center gap-3'>
              {available && (
                <SidebarTrigger
                  className='size-11 md:hidden'
                  aria-label={t('Toggle workbench navigation')}
                />
              )}
              {available && <StudioWorkspacePicker />}
            </div>
            <div className='flex shrink-0 items-center gap-2'>
              {available && (
                <Button
                  variant='ghost'
                  className='max-md:size-11 max-md:p-0'
                  aria-label={t('Conversations')}
                  render={<Link to='/agent-platform/chat' />}
                >
                  <MessagesSquare className='md:hidden' aria-hidden='true' />
                  <span className='hidden md:inline'>{t('Conversations')}</span>
                </Button>
              )}
              <ThemeSwitch />
              <ProfileDropdown />
            </div>
          </header>
          <div className='studio-page'>
            <h1 className='sr-only'>{t('Agent workbench')}</h1>
            {content}
            {(retainOutlet || historicalRunView) && (
              <div
                hidden={!available && !historicalRunView}
                inert={!available && !historicalRunView}
              >
                <Outlet key={session} />
              </div>
            )}
          </div>
        </SidebarInset>
      </div>
    </SidebarProvider>
  )
}
