import { Link, useLocation } from '@tanstack/react-router'
import { ArrowUpRight, Globe, Lock, Pencil, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'

import type { WorkspaceWriteSession } from '../lib/workspace-write-transport'
import { deleteResource, type UserResource } from './api'
import { useResourceAction } from './queries'
import { ToolPreview } from './tool-preview'

export function ResourceDetail(props: {
  id: string
  resource: UserResource
  session?: WorkspaceWriteSession
  onClose: () => void
  onEdit: () => void
  onDeleted: () => void
}) {
  const { t } = useTranslation()
  const resource = props.resource
  const returnTo = useLocation({ select: (location) => location.href })
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    panel.current?.focus({ preventScroll: true })
    panel.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }, [])
  const official = resource.origin === 'official'
  return (
    <aside
      id={props.id}
      ref={panel}
      tabIndex={-1}
      aria-label={official ? t(resource.name) : resource.name}
      className='resource-detail'
    >
      <div className='resource-detail-header'>
        <h3>{official ? t(resource.name) : resource.name}</h3>
        <Button
          variant='ghost'
          size='icon'
          className='size-11 shrink-0'
          aria-label={t('Close panel')}
          onClick={props.onClose}
        >
          <X aria-hidden='true' />
        </Button>
      </div>
      <div className='resource-provenance'>
        <span>{t(official ? 'Official resources' : 'Community uploads')}</span>
        <span>
          {resource.visibility === 'private' ? (
            <Lock size={14} />
          ) : (
            <Globe size={14} />
          )}
          {t(resource.visibility === 'private' ? 'Private' : 'Public')}
        </span>
      </div>
      <p>{official ? t(resource.description) : resource.description}</p>
      <dl>
        <dt>{t('Publisher')}</dt>
        <dd>{resource.publisher}</dd>
        <dt>{t('Version')}</dt>
        <dd>{resource.version}</dd>
        {resource.license && (
          <>
            <dt>{t('License')}</dt>
            <dd>{t(resource.license)}</dd>
          </>
        )}
      </dl>
      {resource.is_owner && props.session && (
        <ResourceOwnerActions
          resource={resource}
          session={props.session}
          onEdit={props.onEdit}
          onDeleted={props.onDeleted}
        />
      )}
      {resource.kind === 'skill' && (
        <>
          <p>
            {t(
              'Use this Skill in the Agent instructions or attach it to a workflow node.'
            )}
          </p>
          <pre>{resource.instruction}</pre>
          <CopyButton
            value={resource.content}
            aria-label={t('Copy SKILL.md')}
            size='default'
            variant='outline'
          >
            {t('Copy SKILL.md')}
          </CopyButton>
          <Button
            className='mt-3'
            variant='outline'
            render={<Link to='/agent-platform/agents' />}
          >
            {t('Open Agent Studio')}
            <ArrowUpRight size={16} />
          </Button>
        </>
      )}
      {resource.kind === 'tool' && (
        <>
          {resource.origin === 'community' && <pre>{resource.content}</pre>}
          {props.session ? (
            <ToolPreview
              key={`${resource.id}:${resource.revision}`}
              resource={resource}
              userId={props.session.userId}
              sessionId={props.session.sessionId}
            />
          ) : (
            <Button
              variant='outline'
              render={<Link to='/sign-in' search={{ redirect: returnTo }} />}
            >
              {t('Sign in to try this tool')}
            </Button>
          )}
          <Button
            className='mt-3'
            variant='outline'
            render={<Link to='/agent-platform/collaboration' />}
          >
            {t('Open workflow canvas')}
            <ArrowUpRight size={16} />
          </Button>
        </>
      )}
      {resource.kind === 'mcp' && (
        <>
          <p>
            {t(
              'Connect your own server and authorize its tools before using it. This entry does not install software or grant access.'
            )}
          </p>
          <pre>{resource.content}</pre>
          <CopyButton
            value={resource.content}
            aria-label={t('Copy connection template')}
            size='default'
            variant='outline'
          >
            {t('Copy connection template')}
          </CopyButton>
          <Button
            className='mt-3'
            variant='outline'
            render={<Link to='/agent-platform/mcp' />}
          >
            {t('Manage MCP connections')}
            <ArrowUpRight size={16} />
          </Button>
        </>
      )}
      {/^https?:\/\//i.test(resource.source) && (
        <a
          href={resource.source}
          target='_blank'
          rel='noreferrer'
          className='resource-source'
        >
          {t('View source and setup')}
          <ArrowUpRight size={16} />
        </a>
      )}
    </aside>
  )
}
function ResourceOwnerActions(props: {
  resource: UserResource
  session: WorkspaceWriteSession
  onEdit: () => void
  onDeleted: () => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const mutation = useResourceAction(
    props.session,
    (_: void, signal) => deleteResource(props.resource, props.session, signal),
    props.onDeleted
  )
  return (
    <>
      <div className='mb-5 flex flex-wrap gap-2'>
        <Button variant='outline' onClick={props.onEdit}>
          <Pencil size={16} />
          {t('Edit resource')}
        </Button>
        <Button variant='ghost' onClick={() => setOpen(true)}>
          <Trash2 size={16} />
          {t('Delete')}
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('Delete resource')}
        desc={t(
          'This resource will no longer be available to add or use. Existing run history is preserved.'
        )}
        confirmText={t('Delete')}
        destructive
        isLoading={mutation.isPending}
        handleConfirm={() => mutation.mutate()}
      />
    </>
  )
}
