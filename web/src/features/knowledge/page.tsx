import { Link, useNavigate } from '@tanstack/react-router'
import { BookOpen, Files, MessageSquare, Plus } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { ProfileDropdown } from '@/components/profile-dropdown'
import { SkipToMain } from '@/components/skip-to-main'
import { ThemeSwitch } from '@/components/theme-switch'
import { Button } from '@/components/ui/button'
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAgentPageContext } from '@/features/agent-platform/agents/queries'
import { AgentRuntimeSettingsLink } from '@/features/agent-platform/components/agent-runtime-settings-link'
import {
  isAgentPlatformAvailable,
  useAgentPlatformCapabilities,
} from '@/features/agent-platform/queries'
import { useAuthStore } from '@/stores/auth-store'

import { listKnowledgeBases } from './api'
import { BaseDetail } from './base-detail'
import { BaseEditor } from './base-editor'
import { KnowledgeChat } from './chat'
import {
  useKnowledgeDirectory,
  type KnowledgeDirectoryEntry,
  type KnowledgeDirectoryState,
} from './directory'
import { useKnowledgeQuery, type KnowledgeScope } from './queries'
import type { KnowledgeBase } from './schemas'
import { KnowledgeSidebar } from './sidebar'
import { KnowledgeWorkspacePicker } from './workspace-picker'

import './knowledge.css'
import './workbench.css'

export function KnowledgeFrame(props: {
  children: ReactNode
  sidebar?: ReactNode
  workspaceName?: string
  baseName?: string
  busy?: boolean
  onChooseWorkspace?: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className='knowledge-layout'>
      {props.sidebar ?? <KnowledgeSidebar />}
      <SidebarInset id='content' tabIndex={-1} className='knowledge-inset'>
        <header className='knowledge-topbar'>
          <div className='knowledge-topbar-location'>
            <SidebarTrigger
              className='size-11 md:hidden'
              aria-label={t('Toggle knowledge navigation')}
            />
            <Button
              variant='ghost'
              disabled={props.busy}
              onClick={props.onChooseWorkspace}
              render={
                props.onChooseWorkspace ? undefined : (
                  <Link to='/knowledge' search={{}} />
                )
              }
            >
              {props.workspaceName ?? t('Choose a workspace')}
            </Button>
          </div>
          <div className='flex shrink-0 items-center gap-1'>
            <ThemeSwitch />
            <ProfileDropdown />
          </div>
        </header>
        <div className='knowledge-stage'>{props.children}</div>
      </SidebarInset>
    </div>
  )
}

export function KnowledgePage(props: {
  workspaceId?: string
  knowledgeId?: string
}) {
  const { t } = useTranslation()
  const capability = useAgentPlatformCapabilities()
  const sessionKey = useAuthStore(
    (state) => `${state.auth.user?.id}:${state.auth.session?.sid}`
  )
  const available = isAgentPlatformAvailable(capability)
  let message: ReactNode
  if (capability.isError || capability.fetchStatus === 'paused') {
    message = (
      <ErrorState
        title={t('Unable to check knowledge availability')}
        onRetry={() => void capability.refetch()}
      />
    )
  } else if (capability.isPending || !capability.isFetchedAfterMount) {
    message = <LoadingState />
  } else if (!capability.data?.enabled) {
    message = (
      <EmptyState
        icon={BookOpen}
        title={t('Knowledge is unavailable')}
        description={t(
          'Ask your administrator to enable the Agent platform to use workspace knowledge.'
        )}
        action={<AgentRuntimeSettingsLink />}
      />
    )
  }
  return (
    <SidebarProvider defaultOpen className='knowledge-workbench'>
      <SkipToMain />
      {message && (
        <KnowledgeFrame>
          <div className='knowledge-management'>{message}</div>
        </KnowledgeFrame>
      )}
      {capability.data?.enabled && capability.isFetchedAfterMount && (
        <div
          key={sessionKey}
          className='knowledge-retained'
          hidden={!available}
          inert={!available}
        >
          <KnowledgeDirectoryPage
            workspaceId={props.workspaceId}
            knowledgeId={props.knowledgeId}
          />
        </div>
      )}
    </SidebarProvider>
  )
}

function KnowledgeDirectoryPage(props: {
  workspaceId?: string
  knowledgeId?: string
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const directory = useKnowledgeDirectory()
  const [defaultWorkspaceId, setDefaultWorkspaceId] = useState<string>()
  const [chooseWorkspace, setChooseWorkspace] = useState(false)
  const preferredWorkspace =
    directory.personalWorkspaceId ?? directory.workspaces[0]?.id
  useEffect(() => {
    if (!defaultWorkspaceId && directory.personalReady && preferredWorkspace) {
      setDefaultWorkspaceId(preferredWorkspace)
    }
  }, [defaultWorkspaceId, directory.personalReady, preferredWorkspace])
  const knowledgeWorkspace = props.knowledgeId
    ? directory.entries.find((entry) => entry.base.id === props.knowledgeId)
        ?.workspaceId
    : undefined
  const selectedWorkspaceId =
    props.workspaceId ?? knowledgeWorkspace ?? defaultWorkspaceId
  const onSelectEntry = (entry: KnowledgeDirectoryEntry) => {
    setChooseWorkspace(false)
    void navigate({
      to: '/knowledge',
      search: { workspace_id: entry.workspaceId, knowledge_id: entry.base.id },
    })
  }
  const onChooseWorkspace = () => setChooseWorkspace(true)
  if (selectedWorkspaceId && !chooseWorkspace) {
    return (
      <ScopedKnowledge
        key={selectedWorkspaceId}
        workspaceId={selectedWorkspaceId}
        knowledgeId={props.knowledgeId}
        directory={directory}
        onSelectEntry={onSelectEntry}
        onChooseWorkspace={onChooseWorkspace}
      />
    )
  }
  return (
    <KnowledgeFrame
      workspaceName={t('All knowledge')}
      onChooseWorkspace={onChooseWorkspace}
      sidebar={
        <KnowledgeSidebar
          directory={directory}
          onSelectEntry={onSelectEntry}
          onChooseWorkspace={onChooseWorkspace}
          refreshing={directory.refreshing}
          onRefresh={directory.refresh}
        />
      }
    >
      <div className='knowledge-management knowledge-onboarding'>
        {!chooseWorkspace && directory.loading && !directory.personalReady ? (
          <LoadingState />
        ) : (
          <KnowledgeWorkspacePicker
            directory={directory}
            onSelect={(id) => {
              setChooseWorkspace(false)
              void navigate({ to: '/knowledge', search: { workspace_id: id } })
            }}
          />
        )}
      </div>
    </KnowledgeFrame>
  )
}

function ScopedKnowledge(props: {
  workspaceId: string
  knowledgeId?: string
  directory: KnowledgeDirectoryState
  onSelectEntry: (entry: KnowledgeDirectoryEntry) => void
  onChooseWorkspace: () => void
}) {
  const { t } = useTranslation()
  const context = useAgentPageContext(props.workspaceId)
  const [denied, setDenied] = useState(false)
  const onDenied = useCallback(() => setDenied(true), [])
  if (context.denied || denied) {
    return (
      <KnowledgeFrame
        onChooseWorkspace={props.onChooseWorkspace}
        sidebar={
          <KnowledgeSidebar
            directory={{
              ...props.directory,
              entries: props.directory.entries.filter(
                (entry) => entry.workspaceId !== props.workspaceId
              ),
              workspaces: props.directory.workspaces.filter(
                (workspace) => workspace.id !== props.workspaceId
              ),
            }}
            onSelectEntry={props.onSelectEntry}
            onChooseWorkspace={props.onChooseWorkspace}
          />
        }
      >
        <EmptyState
          icon={BookOpen}
          title={t('Knowledge access is unavailable')}
          description={t(
            'This workspace is unavailable or your access has changed.'
          )}
          action={
            <Button variant='outline' onClick={props.onChooseWorkspace}>
              {t('Change workspace')}
            </Button>
          }
        />
      </KnowledgeFrame>
    )
  }
  if (!context.session) {
    return (
      <KnowledgeFrame
        onChooseWorkspace={props.onChooseWorkspace}
        sidebar={
          <KnowledgeSidebar
            directory={props.directory}
            onSelectEntry={props.onSelectEntry}
            onChooseWorkspace={props.onChooseWorkspace}
          />
        }
      >
        <LoadingState />
      </KnowledgeFrame>
    )
  }
  return (
    <KnowledgeWorkspace
      knowledgeId={props.knowledgeId}
      workspaceName={context.detail?.name}
      personal={context.detail?.personal}
      directory={props.directory}
      onSelectEntry={props.onSelectEntry}
      onChooseWorkspace={props.onChooseWorkspace}
      accessError={context.query.data?.kind === 'error'}
      onRetryAccess={() => void context.query.refetch()}
      scope={{
        workspaceId: props.workspaceId,
        session: context.session,
        enabled: context.verified && context.detail?.status === 'active',
        canWrite:
          context.detail?.effective_permissions.includes('agent:write') ??
          false,
        onDenied,
      }}
    />
  )
}

export function KnowledgeWorkspace(props: {
  scope: KnowledgeScope
  knowledgeId?: string
  workspaceName?: string
  personal?: boolean
  accessError?: boolean
  onRetryAccess?: () => void
  directory?: KnowledgeDirectoryState
  onSelectEntry?: (entry: KnowledgeDirectoryEntry) => void
  onChooseWorkspace?: () => void
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [editor, setEditor] = useState<{ original?: KnowledgeBase }>()
  const [view, setView] = useState('chat')
  const [conversation, setConversation] = useState(0)
  const [busy, setBusy] = useState(false)
  const chatTab = useRef<HTMLButtonElement>(null)
  const chatDraft = useRef<{ suggest: (query: string) => void }>(null)
  const sourcesTab = useRef<HTMLButtonElement>(null)
  const showChat = () => {
    setView('chat')
    chatTab.current?.focus()
  }
  const showSources = () => {
    setView('sources')
    sourcesTab.current?.focus()
  }
  const bases = useKnowledgeQuery(props.scope, ['bases'], (signal) =>
    listKnowledgeBases(props.scope.workspaceId, signal)
  )
  const scope = { ...props.scope, enabled: props.scope.enabled && bases.live }
  const selected = props.knowledgeId
    ? bases.data?.items.find((base) => base.id === props.knowledgeId)
    : bases.data?.items[0]
  const refresh = () => void bases.refetch()
  const select = (id?: string, nextView = 'chat') => {
    if (busy) return
    setEditor(undefined)
    setView(nextView)
    void navigate({
      to: '/knowledge',
      search: { workspace_id: props.scope.workspaceId, knowledge_id: id },
    })
  }
  const newConversation = () => {
    if (busy) return
    setEditor(undefined)
    setView('chat')
    setConversation((value) => value + 1)
  }
  const directory = props.directory
    ? {
        ...props.directory,
        refresh: () => {
          props.directory?.refresh()
          if (
            !props.directory?.workspaces.some(
              (workspace) => workspace.id === props.scope.workspaceId
            )
          ) {
            refresh()
          }
        },
        entries: [
          ...props.directory.entries.filter(
            (entry) => entry.workspaceId !== props.scope.workspaceId
          ),
          ...(bases.isSuccess ? (bases.data?.items ?? []) : []).map((base) => ({
            workspaceId: props.scope.workspaceId,
            workspaceName: props.workspaceName ?? '',
            personal:
              props.personal === true ||
              props.directory?.personalWorkspaceId ===
                props.scope.workspaceId ||
              props.directory?.workspaces.some(
                (workspace) =>
                  workspace.id === props.scope.workspaceId && workspace.personal
              ) === true,
            base,
          })),
        ],
      }
    : undefined
  return (
    <KnowledgeFrame
      workspaceName={props.workspaceName}
      baseName={selected?.name}
      busy={busy}
      onChooseWorkspace={props.onChooseWorkspace}
      sidebar={
        <KnowledgeSidebar
          bases={bases.data?.items}
          selectedId={selected?.id}
          view={editor ? 'sources' : view}
          busy={busy}
          canCreate={scope.enabled && scope.canWrite}
          onSelect={select}
          onNewConversation={selected ? newConversation : undefined}
          onView={(next) => {
            setEditor(undefined)
            setView(next)
          }}
          onCreate={() => setEditor({})}
          onRefresh={directory?.refresh ?? refresh}
          refreshing={bases.isFetching || directory?.refreshing}
          workspaceId={scope.workspaceId}
          directory={directory}
          onSelectEntry={
            props.onSelectEntry
              ? (entry) => {
                  if (busy) return
                  setEditor(undefined)
                  setView('chat')
                  props.onSelectEntry?.(entry)
                }
              : undefined
          }
          onChooseWorkspace={props.onChooseWorkspace}
        />
      }
    >
      {(props.accessError || bases.isError) && (
        <ErrorState
          className='knowledge-connection-error'
          title={t('Unable to verify workspace access')}
          description={t(
            'Editing is paused until the connection recovers. Your unsaved changes are kept on this page.'
          )}
          onRetry={() => {
            refresh()
            props.onRetryAccess?.()
          }}
        />
      )}
      {!bases.data && !bases.isError && <LoadingState />}
      {editor && (
        <div className='knowledge-management'>
          <BaseEditor
            scope={scope}
            original={editor.original}
            onCancel={() => setEditor(undefined)}
            onSaved={(base) => {
              select(base.id, editor.original ? view : 'sources')
              refresh()
            }}
          />
        </div>
      )}
      {bases.data && !selected && !editor && (
        <div className='knowledge-management knowledge-onboarding'>
          <EmptyState
            icon={BookOpen}
            title={t(
              bases.data.items.length
                ? 'Choose a knowledge base'
                : 'Start a conversation with your knowledge'
            )}
            description={t(
              'Create a knowledge base, then upload a document, paste text or choose an example to try retrieval.'
            )}
            action={
              scope.canWrite ? (
                <Button disabled={!scope.enabled} onClick={() => setEditor({})}>
                  <Plus aria-hidden='true' />
                  {t('Create knowledge base')}
                </Button>
              ) : undefined
            }
          />
        </div>
      )}
      {selected && (
        <Tabs
          key={selected.id}
          value={view}
          onValueChange={(value) => setView(value)}
          className='knowledge-workspace-tabs'
          hidden={!!editor}
          inert={!!editor}
        >
          <div className='knowledge-context-bar'>
            <div className='knowledge-context-name'>
              <BookOpen size={18} aria-hidden='true' />
              <h1>{selected.name}</h1>
              <span>
                {t('{{count}} documents', { count: selected.document_count })}
              </span>
            </div>
            <TabsList
              variant='line'
              aria-label={t('Knowledge workspace views')}
            >
              <TabsTrigger ref={chatTab} value='chat'>
                <MessageSquare aria-hidden='true' />
                {t('Knowledge chat')}
              </TabsTrigger>
              <TabsTrigger ref={sourcesTab} value='sources'>
                <Files aria-hidden='true' />
                {t('Manage sources')}
              </TabsTrigger>
            </TabsList>
          </div>
          <TabsContent value='chat' keepMounted className='knowledge-chat-view'>
            {scope.canWrite ? (
              <KnowledgeChat
                draftRef={chatDraft}
                key={`${selected.id}:${conversation}`}
                scope={scope}
                base={selected}
                onManageSources={showSources}
                onBusyChange={setBusy}
              />
            ) : (
              <EmptyState
                title={t('Knowledge chat requires source access')}
                description={t(
                  'An administrator or developer can ask questions using this workspace’s documents. You can still browse document metadata.'
                )}
                action={
                  <Button variant='outline' onClick={showSources}>
                    {t('Manage sources')}
                  </Button>
                }
              />
            )}
          </TabsContent>
          <TabsContent
            value='sources'
            keepMounted
            className='knowledge-management-view'
          >
            <div className='knowledge-management'>
              <BaseDetail
                scope={{ ...scope, enabled: scope.enabled && !busy }}
                base={selected}
                onChanged={refresh}
                onDeleted={() => {
                  select()
                  refresh()
                }}
                onEdit={() => setEditor({ original: selected })}
                onAskQuestion={showChat}
                onAskFromSearch={(query) => {
                  chatDraft.current?.suggest(query)
                  showChat()
                }}
              />
            </div>
          </TabsContent>
        </Tabs>
      )}
    </KnowledgeFrame>
  )
}
