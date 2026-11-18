import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Globe,
  Lock,
  Plug,
  Plus,
  Search,
  Wrench,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DatasetPagination } from '@/features/datasets/components/pagination'

import type { UserResource } from './api'
import { resourceLabels, type ResourceKind } from './catalog'
import { useResourcePage, useResourceSession } from './queries'
import { ResourceDetail } from './resource-detail'
import { ResourceEditor } from './resource-editor'

import './library.css'

const kinds = ['skill', 'tool', 'mcp'] as const
const icons = { skill: BookOpen, tool: Wrench, mcp: Plug }
const introductions = {
  skill:
    'Reusable instructions for research, writing and review. Add expertise to your Agents.',
  tool: 'Predictable text operations and reusable pipelines. Try them here, then use them in a workflow.',
  mcp: 'Discover connection templates for external services. Configure and authorize each connection in your workspace.',
}

export function ResourceLibrary(props: {
  kind?: ResourceKind
  publicView?: boolean
  initialScope?: 'public' | 'mine'
}) {
  const session = useResourceSession()
  return (
    <ResourceLibraryContent
      key={`${session?.userId}:${session?.sessionId}:${props.kind ?? 'hall'}:${props.initialScope ?? 'public'}`}
      {...props}
    />
  )
}

function ResourceLibraryContent(props: {
  kind?: ResourceKind
  publicView?: boolean
  initialScope?: 'public' | 'mine'
}) {
  const { t } = useTranslation()
  const session = useResourceSession()
  const [scope, setScope] = useState<'public' | 'mine'>(
    props.initialScope ?? 'public'
  )
  const [origin, setOrigin] = useState<'official' | 'community'>()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(24)
  const [selectedId, setSelectedId] = useState<string>()
  const [editor, setEditor] = useState<{ original?: UserResource }>()
  const query = useResourcePage({
    scope,
    kind: props.kind,
    origin: scope === 'mine' ? undefined : origin,
    q: search.trim(),
    limit: pageSize,
    offset: (page - 1) * pageSize,
  })
  const items =
    !query.isError && query.isFetchedAfterMount ? (query.data?.items ?? []) : []
  const selected = items.find((item) => item.id === selectedId)
  const canEdit = Boolean(session) && !query.isError
  const home = props.publicView ? (
    <Link to='/resources' />
  ) : (
    <Link
      to='/agent-platform/library'
      search={{ kind: undefined, scope: undefined }}
    />
  )
  function changeScope(value: 'public' | 'mine') {
    setScope(value)
    setPage(1)
    setSelectedId(undefined)
    setOrigin(undefined)
  }
  return (
    <section
      className={`resource-library ${props.publicView ? 'is-public' : ''}`}
    >
      {props.kind && (
        <Button variant='ghost' className='resource-back' render={home}>
          <ArrowLeft size={16} />
          {t('Resource Hall')}
        </Button>
      )}
      <header className='resource-heading'>
        <div>
          <h2>
            {t(props.kind ? resourceLabels[props.kind] : 'Resource Hall')}
          </h2>
          <p>
            {t(
              props.kind
                ? introductions[props.kind]
                : 'Explore official resources and community uploads. Keep your own resources private or share them with everyone.'
            )}
          </p>
        </div>
        <div className='resource-heading-actions'>
          {session ? (
            <Button onClick={() => setEditor({})} disabled={!canEdit}>
              <Plus size={18} />
              {t('Add resource')}
            </Button>
          ) : (
            <Button
              render={
                props.publicView ? (
                  <Link
                    to='/sign-in'
                    search={{ redirect: `/resources/${props.kind ?? ''}` }}
                  />
                ) : (
                  <Link
                    to='/agent-platform/library'
                    search={{ kind: props.kind, scope: 'mine' }}
                  />
                )
              }
            >
              {t('Sign in to add resources')}
              <ArrowUpRight size={18} />
            </Button>
          )}
        </div>
      </header>
      {editor && session ? (
        <ResourceEditor
          key={editor.original?.id ?? 'new'}
          kind={editor.original?.kind ?? props.kind ?? 'skill'}
          kindLocked={Boolean(props.kind)}
          original={editor.original}
          session={session}
          onCancel={() => setEditor(undefined)}
          onSaved={(resource) => {
            setEditor(undefined)
            changeScope('mine')
            setSearch('')
            setSelectedId(resource.id)
          }}
        />
      ) : (
        <>
          {!props.kind && (
            <nav
              className='resource-directories'
              aria-label={t('Resource categories')}
            >
              {kinds.map((kind) => {
                const Icon = icons[kind]
                return (
                  <Link
                    key={kind}
                    to={
                      props.publicView
                        ? '/resources/$kind'
                        : '/agent-platform/library'
                    }
                    params={props.publicView ? { kind } : undefined}
                    search={props.publicView ? undefined : { kind, scope }}
                    className='resource-directory'
                  >
                    <Icon size={26} aria-hidden='true' />
                    <div>
                      <h3>{t(resourceLabels[kind])}</h3>
                      <p>{t(introductions[kind])}</p>
                    </div>
                    <ArrowRight size={20} aria-hidden='true' />
                  </Link>
                )
              })}
            </nav>
          )}
          <div className='resource-filter'>
            <div
              className='resource-tabs'
              role='group'
              aria-label={t('Resource collection')}
            >
              <Button
                variant={scope === 'public' ? 'secondary' : 'ghost'}
                aria-pressed={scope === 'public'}
                onClick={() => changeScope('public')}
              >
                {t('Public resources')}
              </Button>
              {session && (
                <Button
                  variant={scope === 'mine' ? 'secondary' : 'ghost'}
                  aria-pressed={scope === 'mine'}
                  onClick={() => changeScope('mine')}
                >
                  {t('My resources')}
                </Button>
              )}
            </div>
            <div className='resource-search'>
              <Search size={18} />
              <Input
                aria-label={t('Search resources')}
                placeholder={t('Search resources')}
                value={search}
                maxLength={32}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setPage(1)
                  setSelectedId(undefined)
                }}
              />
              {search && (
                <Button
                  variant='ghost'
                  size='icon'
                  aria-label={t('Clear search')}
                  onClick={() => {
                    setSearch('')
                    setPage(1)
                  }}
                >
                  <X size={16} />
                </Button>
              )}
            </div>
          </div>
          <div className='resource-category-heading'>
            {scope === 'public' ? (
              <div
                className='resource-tabs'
                role='group'
                aria-label={t('Resource source')}
              >
                <Button
                  variant={origin === undefined ? 'secondary' : 'ghost'}
                  aria-pressed={origin === undefined}
                  onClick={() => {
                    setOrigin(undefined)
                    setPage(1)
                    setSelectedId(undefined)
                  }}
                >
                  {t('All sources')}
                </Button>
                <Button
                  variant={origin === 'official' ? 'secondary' : 'ghost'}
                  aria-pressed={origin === 'official'}
                  onClick={() => {
                    setOrigin('official')
                    setPage(1)
                    setSelectedId(undefined)
                  }}
                >
                  {t('Official resources')}
                </Button>
                <Button
                  variant={origin === 'community' ? 'secondary' : 'ghost'}
                  aria-pressed={origin === 'community'}
                  onClick={() => {
                    setOrigin('community')
                    setPage(1)
                    setSelectedId(undefined)
                  }}
                >
                  {t('Community uploads')}
                </Button>
              </div>
            ) : (
              <p>
                {t(
                  'Public resources appear in the hall. Private resources are only available in your personal Agent workspace.'
                )}
              </p>
            )}
            {props.kind === 'mcp' && (
              <Button
                variant='outline'
                render={<Link to='/agent-platform/mcp' />}
              >
                <Plug size={18} />
                {t('Manage MCP connections')}
              </Button>
            )}
          </div>
          {query.isError && (
            <ErrorState
              title={t('Unable to load resources')}
              description={t('Check your connection and try again.')}
              onRetry={() => void query.refetch()}
            />
          )}
          {!query.isError && query.isPending && <LoadingState />}
          {!query.isError && !query.isPending && !items.length && (
            <EmptyState
              title={t(
                scope === 'mine' ? 'No resources yet' : 'No matching resources'
              )}
              description={t(
                scope === 'mine'
                  ? 'Add your first Skill, tool or MCP template. It starts private unless you choose to share it.'
                  : 'Try another search or resource source.'
              )}
              action={
                session && scope === 'mine' ? (
                  <Button onClick={() => setEditor({})}>
                    <Plus size={18} />
                    {t('Add resource')}
                  </Button>
                ) : undefined
              }
            />
          )}
          <div className={`resource-content ${selected ? 'has-detail' : ''}`}>
            <div className='resource-list'>
              {items.map((item) => {
                const Icon = icons[item.kind]
                const official = item.origin === 'official'
                return (
                  <Button
                    key={item.id}
                    variant='ghost'
                    className='resource-row'
                    aria-pressed={selected?.id === item.id}
                    onClick={() => setSelectedId(item.id)}
                  >
                    <span className='resource-card-title'>
                      <Icon size={22} aria-hidden='true' />
                      <strong>{official ? t(item.name) : item.name}</strong>
                    </span>
                    <small className='resource-card-description'>
                      {official ? t(item.description) : item.description}
                    </small>
                    <span className='resource-card-publisher'>
                      {t(official ? 'Official resources' : 'Community uploads')}
                      <span aria-hidden='true'> · </span>
                      {item.publisher}
                    </span>
                    <span className='resource-card-footer'>
                      <span className='resource-state'>
                        {item.visibility === 'private' ? (
                          <Lock size={14} />
                        ) : (
                          <Globe size={14} />
                        )}
                        {t(
                          item.visibility === 'private' ? 'Private' : 'Public'
                        )}
                      </span>
                      <span className='resource-card-action'>
                        {t('View details')}
                        <ArrowRight size={15} aria-hidden='true' />
                      </span>
                    </span>
                  </Button>
                )
              })}
            </div>
            {selected && (
              <ResourceDetail
                key={`${selected.id}:${selected.revision}`}
                resource={selected}
                session={session}
                onClose={() => setSelectedId(undefined)}
                onEdit={() => setEditor({ original: selected })}
                onDeleted={() => setSelectedId(undefined)}
              />
            )}
          </div>
          {!query.isError && query.data && query.data.total > 0 && (
            <div className='mt-6'>
              <DatasetPagination
                page={page}
                pageSize={pageSize}
                total={query.data.total}
                onChange={(next, size) => {
                  setPage(next)
                  setPageSize(size)
                  setSelectedId(undefined)
                }}
                compact
              />
            </div>
          )}
        </>
      )}
    </section>
  )
}
