import { Link } from '@tanstack/react-router'
import {
  ArrowUpRight,
  BookOpen,
  History,
  Plus,
  RefreshCw,
  Search,
  UserRound,
  Users,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar'

import type {
  KnowledgeDirectoryEntry,
  KnowledgeDirectoryState,
} from './directory'
import type { KnowledgeBase } from './schemas'

export function KnowledgeSidebar(props: {
  bases?: KnowledgeBase[]
  directory?: KnowledgeDirectoryState
  selectedId?: string
  workspaceId?: string
  view?: string
  busy?: boolean
  canCreate?: boolean
  refreshing?: boolean
  onSelect?: (id: string) => void
  onSelectEntry?: (entry: KnowledgeDirectoryEntry) => void
  onNewConversation?: () => void
  onView?: (view: string) => void
  onCreate?: () => void
  onChooseWorkspace?: () => void
  onRefresh?: () => void
}) {
  const { t } = useTranslation()
  const { isMobile, setOpenMobile } = useSidebar()
  const [filter, setFilter] = useState('')
  const [ownership, setOwnership] = useState('all')
  const entries: KnowledgeDirectoryEntry[] =
    props.directory?.entries ??
    (props.bases ?? []).map((base) => ({
      base,
      workspaceId: props.workspaceId ?? '',
      workspaceName: '',
      personal: true,
    }))
  const visible = entries.filter(
    (entry) =>
      (ownership === 'all' || (ownership === 'personal') === entry.personal) &&
      `${entry.base.name} ${entry.base.description} ${entry.workspaceName}`
        .toLocaleLowerCase()
        .includes(filter.trim().toLocaleLowerCase())
  )
  const close = () => setOpenMobile(false)
  const refreshing = props.refreshing || props.directory?.refreshing
  const hasError =
    props.directory &&
    (props.directory.personalError ||
      props.directory.workspaceListError ||
      props.directory.failedWorkspaces.length > 0)
  return (
    <Sidebar
      collapsible={isMobile ? 'offcanvas' : 'none'}
      className='knowledge-sidebar'
    >
      <div className='knowledge-sidebar-body'>
        <SidebarHeader>
          <Link
            to='/products/$productId'
            params={{ productId: 'knowledge' }}
            className='knowledge-brand'
            onClick={close}
          >
            <BookOpen aria-hidden='true' />
            <span>
              AIVale <small>{t('Knowledge')}</small>
            </span>
          </Link>
          <Button
            className='knowledge-new-chat'
            disabled={props.busy || !props.onNewConversation}
            onClick={() => {
              props.onNewConversation?.()
              close()
            }}
          >
            <Plus aria-hidden='true' />
            {t('New conversation')}
          </Button>
        </SidebarHeader>
        <SidebarContent>
          <nav aria-label={t('Knowledge navigation')}>
            <SidebarGroup>
              <div className='knowledge-library-toolbar'>
                <SidebarGroupLabel>{t('Knowledge bases')}</SidebarGroupLabel>
                <Button
                  variant='ghost'
                  size='icon'
                  aria-label={t('Refresh knowledge bases')}
                  disabled={
                    (!props.onRefresh && !props.directory) || refreshing
                  }
                  onClick={props.directory?.refresh ?? props.onRefresh}
                >
                  <RefreshCw
                    size={15}
                    aria-hidden='true'
                    className={
                      refreshing
                        ? 'animate-spin motion-reduce:animate-none'
                        : undefined
                    }
                  />
                </Button>
              </div>
              <div className='knowledge-library-search-wrap'>
                <Search aria-hidden='true' />
                <Input
                  aria-label={t('Search knowledge bases')}
                  placeholder={t('Search knowledge bases')}
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  className='knowledge-library-search'
                />
              </div>
              {props.directory && (
                <div
                  className='knowledge-library-filters'
                  role='group'
                  aria-label={t('Knowledge ownership')}
                >
                  {[
                    { value: 'all', label: 'All' },
                    { value: 'personal', label: 'Personal' },
                    { value: 'team', label: 'Team' },
                  ].map((item) => (
                    <Button
                      key={item.value}
                      variant='ghost'
                      size='sm'
                      aria-pressed={ownership === item.value}
                      onClick={() => setOwnership(item.value)}
                    >
                      {t(item.label)}
                    </Button>
                  ))}
                </div>
              )}
              {props.directory?.loading && !entries.length && (
                <p className='knowledge-sidebar-empty' role='status'>
                  {t('Loading knowledge bases...')}
                </p>
              )}
              {[true, false].map((personal) => {
                const group = visible.filter(
                  (entry) => entry.personal === personal
                )
                if (!group.length) return null
                const Icon = personal ? UserRound : Users
                return (
                  <div
                    key={String(personal)}
                    className='knowledge-directory-group'
                  >
                    {props.directory && (
                      <h2>
                        <Icon aria-hidden='true' />
                        {t(personal ? 'Personal knowledge' : 'Team knowledge')}
                        <span>{group.length}</span>
                      </h2>
                    )}
                    <SidebarMenu>
                      {group.map((entry) => (
                        <SidebarMenuItem
                          key={`${entry.workspaceId}:${entry.base.id}`}
                        >
                          <SidebarMenuButton
                            className='knowledge-nav-library'
                            isActive={
                              props.selectedId === entry.base.id &&
                              props.workspaceId === entry.workspaceId
                            }
                            aria-pressed={
                              props.selectedId === entry.base.id &&
                              props.workspaceId === entry.workspaceId
                            }
                            disabled={props.busy}
                            onClick={() => {
                              if (props.onSelectEntry) {
                                props.onSelectEntry(entry)
                              } else props.onSelect?.(entry.base.id)
                              close()
                            }}
                          >
                            <BookOpen aria-hidden='true' />
                            <span>
                              <strong>{entry.base.name}</strong>
                              <small>
                                {!entry.personal && `${entry.workspaceName} · `}
                                {t('{{count}} documents', {
                                  count: entry.base.document_count,
                                })}
                              </small>
                            </span>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      ))}
                    </SidebarMenu>
                  </div>
                )
              })}
              {!visible.length && !props.directory?.loading && (
                <p className='knowledge-sidebar-empty'>
                  {t(
                    filter || ownership !== 'all'
                      ? 'No knowledge bases match this search.'
                      : 'Your knowledge bases will appear here.'
                  )}
                </p>
              )}
              {hasError && (
                <div className='knowledge-directory-error' role='alert'>
                  <p>{t('Some knowledge bases could not be loaded.')}</p>
                  <Button
                    variant='link'
                    size='sm'
                    onClick={props.directory?.retry}
                  >
                    {t('Retry')}
                  </Button>
                </div>
              )}
              {props.directory?.hasMore && (
                <Button
                  className='knowledge-directory-more'
                  variant='ghost'
                  disabled={refreshing}
                  onClick={props.directory.loadMore}
                >
                  {t('Load more workspaces')}
                </Button>
              )}
              <Button
                className='knowledge-create-library'
                variant='ghost'
                disabled={
                  props.busy ||
                  (props.workspaceId
                    ? !props.canCreate
                    : !props.onChooseWorkspace)
                }
                onClick={() => {
                  if (props.canCreate && props.onCreate) props.onCreate()
                  else props.onChooseWorkspace?.()
                  close()
                }}
              >
                <Plus aria-hidden='true' />
                {t('Create knowledge base')}
              </Button>
            </SidebarGroup>
          </nav>
        </SidebarContent>
        <SidebarFooter>
          <SidebarMenu>
            {props.workspaceId && (
              <SidebarMenuItem>
                <SidebarMenuButton
                  render={<Link to='/usage-logs' onClick={close} />}
                >
                  <History aria-hidden='true' />
                  <span>{t('Usage logs')}</span>
                  <ArrowUpRight aria-hidden='true' className='ml-auto' />
                </SidebarMenuButton>
              </SidebarMenuItem>
            )}
            <SidebarMenuItem>
              <SidebarMenuButton
                render={
                  props.workspaceId ? (
                    <Link
                      to='/agent-platform/w/$workspace_id/agents'
                      params={{ workspace_id: props.workspaceId }}
                      onClick={close}
                    />
                  ) : (
                    <Link to='/agent-platform/chat' onClick={close} />
                  )
                }
              >
                <ArrowUpRight aria-hidden='true' />
                <span>{t('Open Agent Studio')}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </div>
    </Sidebar>
  )
}
