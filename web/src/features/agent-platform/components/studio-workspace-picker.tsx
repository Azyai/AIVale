import { useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import {
  Check,
  ChevronsUpDown,
  FolderKanban,
  Plus,
  Users,
  UserRound,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

import { useStudioDirectory, type StudioWorkspace } from '../studio-catalog-api'
import { PersonalWorkspacePage } from './personal-workspace'
import { WorkspaceCreateAction } from './workspace-create-action'

export function StudioWorkspaceCreate(props: {
  onCreated?: (id: string) => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
  hideTrigger?: boolean
}) {
  const { t } = useTranslation()
  const [internalOpen, setInternalOpen] = useState(false)
  const open = props.open ?? internalOpen
  const setOpen = (value: boolean) => {
    setInternalOpen(value)
    props.onOpenChange?.(value)
  }
  const [personal, setPersonal] = useState(false)
  const client = useQueryClient()
  const refresh = () =>
    void client.invalidateQueries({ queryKey: ['agent-platform'] })
  return (
    <>
      {!props.hideTrigger && (
        <Button variant='outline' onClick={() => setOpen(true)}>
          <Plus aria-hidden='true' />
          {t('Create workspace')}
        </Button>
      )}
      <Dialog
        open={open}
        onOpenChange={(value) => {
          setOpen(value)
          if (!value) {
            setPersonal(false)
            refresh()
          }
        }}
        title={t('Create workspace')}
        contentClassName='agent-studio'
        description={t(
          'Keep personal projects private, or share work with your team.'
        )}
      >
        {personal ? (
          <PersonalWorkspacePage
            onSaved={(id) => {
              setOpen(false)
              setPersonal(false)
              refresh()
              props.onCreated?.(id)
            }}
            onOpen={() => {
              setOpen(false)
              setPersonal(false)
            }}
          />
        ) : (
          <div className='studio-workspace-types'>
            <section>
              <UserRound aria-hidden='true' />
              <h3>{t('Personal workspace')}</h3>
              <p>
                {t(
                  'A private space for your Agents and workflows. Only you can access it.'
                )}
              </p>
              <Button variant='outline' onClick={() => setPersonal(true)}>
                {t('Set up personal workspace')}
              </Button>
            </section>
            <section>
              <Users aria-hidden='true' />
              <h3>{t('Team workspace')}</h3>
              <p>
                {t(
                  'Share Agents and workflows with selected members of your team. Team owners can create workspaces.'
                )}
              </p>
              <WorkspaceCreateAction
                onCreated={(id) => {
                  setOpen(false)
                  refresh()
                  props.onCreated?.(id)
                }}
              />
            </section>
          </div>
        )}
      </Dialog>
    </>
  )
}

export function StudioWorkspacePicker() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const directory = useStudioDirectory()
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [search, setSearch] = useState('')
  const currentId =
    location.pathname.match(/\/w\/(\d+)(?:\/|$)/)?.[1] ??
    String(location.search.workspace_id ?? '')
  const current = directory.workspaces.find(
    (workspace) => workspace.id === currentId
  )
  const select = (workspace: StudioWorkspace) => {
    setOpen(false)
    const destination = location.pathname.endsWith('/collaboration')
      ? '/agent-platform/w/$workspace_id/collaboration'
      : '/agent-platform/w/$workspace_id/agents'
    void navigate({ to: destination, params: { workspace_id: workspace.id } })
  }
  const filtered = directory.workspaces.filter((workspace) =>
    workspace.name.toLocaleLowerCase().includes(search.toLocaleLowerCase())
  )
  return (
    <>
      <Button
        variant='ghost'
        className='studio-workspace-trigger min-w-0 shrink'
        onClick={() => setOpen(true)}
        aria-label={t('Switch workspace')}
      >
        <FolderKanban aria-hidden='true' />
        <span className='truncate'>{current?.name ?? t('All workspaces')}</span>
        <ChevronsUpDown aria-hidden='true' />
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('Switch workspace')}
        description={t('Choose where your Agents and workflows live.')}
        footer={
          <div className='flex w-full flex-wrap justify-between gap-2'>
            <Button
              variant='ghost'
              render={
                <Link
                  to='/agent-platform/workspaces'
                  onClick={() => setOpen(false)}
                />
              }
            >
              {t('Manage workspaces')}
            </Button>
            <Button
              variant='outline'
              onClick={() => {
                setOpen(false)
                setCreating(true)
              }}
            >
              <Plus aria-hidden='true' />
              {t('Create workspace')}
            </Button>
          </div>
        }
      >
        <Input
          aria-label={t('Search workspaces')}
          placeholder={t('Search workspaces')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {directory.query.isError && (
          <ErrorState onRetry={() => void directory.query.refetch()} />
        )}
        {!directory.query.isError && !directory.query.isFetchedAfterMount && (
          <LoadingState />
        )}
        {!directory.query.isError && directory.query.isFetchedAfterMount && (
          <div className='studio-workspace-options'>
            {(['personal', 'team'] as const).map((kind) => (
              <section key={kind}>
                <h3>
                  {t(
                    kind === 'personal'
                      ? 'Personal workspace'
                      : 'Team workspaces'
                  )}
                </h3>
                {filtered
                  .filter((row) => row.personal === (kind === 'personal'))
                  .map((workspace) => (
                    <Button
                      key={workspace.id}
                      variant='ghost'
                      className='studio-workspace-option'
                      onClick={() => select(workspace)}
                    >
                      {workspace.personal ? (
                        <UserRound aria-hidden='true' />
                      ) : (
                        <Users aria-hidden='true' />
                      )}
                      <span className='truncate'>{workspace.name}</span>
                      {currentId === workspace.id && (
                        <Check aria-hidden='true' />
                      )}
                    </Button>
                  ))}
              </section>
            ))}
            {!filtered.length && (
              <EmptyState
                title={t('No workspaces found')}
                className='min-h-32'
              />
            )}
          </div>
        )}
      </Dialog>
      <StudioWorkspaceCreate
        open={creating}
        onOpenChange={setCreating}
        hideTrigger
        onCreated={(id) =>
          select({ id, name: '', personal: false, status: 'active' })
        }
      />
    </>
  )
}
