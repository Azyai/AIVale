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
import { Link, useLocation } from '@tanstack/react-router'
import {
  ArrowUpRight,
  BookOpen,
  Bot,
  FolderKanban,
  History,
  KeyRound,
  Library,
  Network,
  MessageSquare,
  UserRound,
} from 'lucide-react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarHeader,
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubItem,
  SidebarMenuSubButton,
  useSidebar,
} from '@/components/ui/sidebar'
import { useStatus } from '@/hooks/use-status'
import {
  isSitePageVisible,
  parseSitePageVisibilityFromStatus,
} from '@/lib/nav-modules'
import { useAuthStore } from '@/stores/auth-store'

import { workspaceIdSchema } from '../lib/workspace-read-transport'
import { resourceLabels } from '../library/catalog'
import { useAgentWorkspace, usePersonalWorkspace } from '../queries'

export function AgentPlatformSidebar() {
  const { t } = useTranslation()
  const { status } = useStatus()
  const showKnowledge = isSitePageVisible(
    parseSitePageVisibilityFromStatus(status),
    'knowledge'
  )
  const path = useLocation({ select: (location) => location.pathname })
  const resourceKind = useLocation({
    select: (location) => location.search.kind,
  })
  const { setOpenMobile, isMobile } = useSidebar()
  const closeMobile = () => setOpenMobile(false)
  const userId = useAuthStore((state) => state.auth.user?.id)
  const personal = usePersonalWorkspace()
  const legacyId = useLocation({
    select: (location) =>
      path.startsWith('/agent-platform/tools/')
        ? workspaceIdSchema.safeParse(location.search.workspace_id).data
        : undefined,
  })
  const pathId = path.match(
    /^\/agent-platform\/w\/([1-9][0-9]{0,18})(?:\/|$)/
  )?.[1]
  const personalId =
    personal.query.data?.kind === 'ready'
      ? personal.query.data.workspace?.workspace_id
      : undefined
  let remembered: string | undefined
  try {
    remembered =
      sessionStorage.getItem(`studio-workspace:${userId}`) ?? undefined
  } catch {
    /* Storage is optional. */
  }
  if (remembered && !/^[1-9][0-9]{0,18}$/.test(remembered)) {
    remembered = undefined
  }
  const personalRoute =
    path === '/agent-platform/personal' || path === '/agent-platform/agents'
  const workspaceId =
    pathId ??
    legacyId ??
    (personalRoute ? personalId : (remembered ?? personalId)) ??
    undefined
  useEffect(() => {
    const selectedId = pathId ?? legacyId
    if (selectedId && userId) {
      try {
        sessionStorage.setItem(`studio-workspace:${userId}`, selectedId)
      } catch {
        /* Storage is optional. */
      }
    }
  }, [pathId, legacyId, userId])
  const workspace = useAgentWorkspace(workspaceId ?? '')
  const current =
    workspace.signedIn &&
    workspace.query.isFetchedAfterMount &&
    !workspace.query.isError &&
    workspace.query.data?.kind === 'ready'
      ? workspace.query.data.workspace
      : undefined
  const agentsActive =
    path === '/agent-platform/agents' || /\/w\/\d+\/agents(?:\/|$)/.test(path)
  const workflowsActive = path.endsWith('/collaboration')
  const links = [
    {
      label: 'Conversations',
      icon: MessageSquare,
      active: path === '/agent-platform/chat',
      link: <Link to='/agent-platform/chat' onClick={closeMobile} />,
    },
    {
      label: 'Agents',
      icon: Bot,
      active: agentsActive,
      link: workspaceId ? (
        <Link
          to='/agent-platform/w/$workspace_id/agents'
          params={{ workspace_id: workspaceId }}
          onClick={closeMobile}
        />
      ) : (
        <Link to='/agent-platform/agents' onClick={closeMobile} />
      ),
    },
    {
      label: 'Workflows',
      icon: Network,
      active: workflowsActive,
      link: workspaceId ? (
        <Link
          to='/agent-platform/w/$workspace_id/collaboration'
          params={{ workspace_id: workspaceId }}
          onClick={closeMobile}
        />
      ) : (
        <Link to='/agent-platform/collaboration' onClick={closeMobile} />
      ),
    },
    {
      label: 'Knowledge bases',
      icon: BookOpen,
      active: false,
      hidden: !showKnowledge,
      link: (
        <Link
          to='/knowledge'
          search={{ workspace_id: workspaceId }}
          onClick={closeMobile}
        />
      ),
    },
    {
      label: 'Resource Hall',
      icon: Library,
      active: path === '/agent-platform/library',
      link: <Link to='/agent-platform/library' onClick={closeMobile} />,
    },
    {
      label: 'Workspaces',
      icon: FolderKanban,
      active:
        path === '/agent-platform/workspaces' ||
        path === '/agent-platform/personal' ||
        /^\/agent-platform\/w\/\d+$/.test(path),
      link: <Link to='/agent-platform/workspaces' onClick={closeMobile} />,
    },
  ]
  return (
    <Sidebar
      collapsible={isMobile ? 'offcanvas' : 'none'}
      className='studio-sidebar'
    >
      <SidebarHeader>
        <Link
          to='/agent-platform/agents'
          className='studio-brand'
          onClick={closeMobile}
        >
          <Bot aria-hidden='true' />
          <span>
            AIVale <small>Agent Studio</small>
          </span>
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label={t('Workbench navigation')}>
          <SidebarGroup>
            <SidebarMenu>
              {links
                .filter((item) => !item.hidden)
                .map((item) => (
                  <SidebarMenuItem key={item.label}>
                    <SidebarMenuButton
                      isActive={item.active}
                      aria-current={item.active ? 'page' : undefined}
                      render={item.link}
                    >
                      <item.icon aria-hidden='true' />
                      <span>{t(item.label)}</span>
                    </SidebarMenuButton>
                    {item.label === 'Resource Hall' && (
                      <SidebarMenuSub>
                        {(['skill', 'tool', 'mcp'] as const).map((kind) => (
                          <SidebarMenuSubItem key={kind}>
                            <SidebarMenuSubButton
                              className='min-h-11'
                              isActive={
                                path === '/agent-platform/library' &&
                                resourceKind === kind
                              }
                              render={
                                <Link
                                  to='/agent-platform/library'
                                  search={{ kind }}
                                  onClick={closeMobile}
                                />
                              }
                            >
                              <span>{t(resourceLabels[kind])}</span>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    )}
                  </SidebarMenuItem>
                ))}
            </SidebarMenu>
          </SidebarGroup>
          <SidebarGroup>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  render={
                    <Link to='/agent-platform/settings' onClick={closeMobile} />
                  }
                >
                  <UserRound aria-hidden='true' />
                  <span>{t('Personal settings')}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              {workspaceId && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={/\/runs(?:\/|$)/.test(path)}
                    render={
                      <Link
                        to='/agent-platform/w/$workspace_id/runs'
                        params={{ workspace_id: workspaceId }}
                        search={{
                          page: 1,
                          page_size: 20,
                          sort: 'created_at:desc,id:desc',
                        }}
                        onClick={closeMobile}
                      />
                    }
                  >
                    <History aria-hidden='true' />
                    <span>{t('Run history')}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}
              {workspaceId &&
                current?.effective_permissions.includes(
                  'credential:manage'
                ) && (
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={path.endsWith('/credentials')}
                      render={
                        <Link
                          to='/agent-platform/w/$workspace_id/credentials'
                          params={{ workspace_id: workspaceId }}
                          search={{
                            page: 1,
                            page_size: 20,
                            type: '',
                            status: '',
                          }}
                          onClick={closeMobile}
                        />
                      }
                    >
                      <KeyRound aria-hidden='true' />
                      <span>{t('Credentials')}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )}
            </SidebarMenu>
          </SidebarGroup>
        </nav>
      </SidebarContent>
      <SidebarFooter>
        <Link
          to='/products/$productId'
          params={{ productId: 'workbench' }}
          className='studio-home-link'
        >
          <ArrowUpRight className='size-4' aria-hidden='true' />
          <span>{t('About Agent Studio')}</span>
        </Link>
      </SidebarFooter>
    </Sidebar>
  )
}
