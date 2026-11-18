import { Search, Check, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

import { usePrivateAgentQuery } from '../agents/queries'
import type { WorkspaceWriteSession } from '../lib/workspace-write-transport'
import {
  searchWorkspaceMembers,
  type MemberCandidate,
} from '../studio-catalog-api'

export function WorkspaceMemberSearch(props: {
  id: string
  workspaceId: string
  session: WorkspaceWriteSession
  disabled: boolean
  value?: MemberCandidate
  existing: string[]
  onChange: (member?: MemberCandidate) => void
}) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  const selected = props.value
  const query = usePrivateAgentQuery(
    ['member-candidates', props.workspaceId, search],
    props.session,
    !props.disabled && Boolean(search),
    (signal) => searchWorkspaceMembers(props.workspaceId, search, signal)
  )
  const rows =
    query.data?.kind === 'ready' && !query.isError ? query.data.data : []
  const submit = () => {
    const next = text.trim()
    if (next === search) void query.refetch()
    else setSearch(next)
  }
  if (selected) {
    return (
      <div className='studio-member-selection'>
        <Check aria-hidden='true' />
        <span>
          {selected.display_name || selected.username}
          <small>@{selected.username}</small>
        </span>
        <Button
          type='button'
          variant='ghost'
          size='icon'
          aria-label={t('Clear selection')}
          disabled={props.disabled}
          onClick={() => {
            props.onChange(undefined)
          }}
        >
          <X aria-hidden='true' />
        </Button>
      </div>
    )
  }
  return (
    <div>
      <div className='flex gap-2'>
        <Input
          id={props.id}
          value={text}
          placeholder={t('Search by username')}
          autoComplete='off'
          disabled={props.disabled}
          maxLength={128}
          onChange={(event) => {
            setText(event.target.value)
            props.onChange(undefined)
            setSearch('')
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              if (text.trim()) submit()
            }
          }}
        />
        <Button
          type='button'
          variant='outline'
          disabled={props.disabled || !text.trim() || query.isFetching}
          onClick={submit}
        >
          <Search aria-hidden='true' />
          {t('Search')}
        </Button>
      </div>
      {search && (
        <div className='studio-member-results' aria-live='polite'>
          {query.isError && (
            <p role='alert'>{t('Unable to search members. Try again.')}</p>
          )}
          {!query.isError && query.isFetching && <p>{t('Searching...')}</p>}
          {!query.isError && !query.isFetching && rows.length === 0 && (
            <p>
              {t('No matching team members. Ask them to join your team first.')}
            </p>
          )}
          {!query.isError &&
            !query.isFetching &&
            rows.map((row) => (
              <Button
                type='button'
                key={row.user_id}
                variant='ghost'
                className='studio-workspace-option'
                disabled={
                  props.disabled || props.existing.includes(row.user_id)
                }
                onClick={() => {
                  props.onChange(row)
                }}
              >
                <span>
                  {row.display_name || row.username}
                  <small>@{row.username}</small>
                </span>
                {props.existing.includes(row.user_id) && (
                  <span>{t('Already added')}</span>
                )}
              </Button>
            ))}
        </div>
      )}
    </div>
  )
}
