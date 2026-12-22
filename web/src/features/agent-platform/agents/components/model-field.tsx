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
import { Check, ChevronDown, Search } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { EmptyState } from '@/components/empty-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

import type { WorkspaceWriteSession } from '../../lib/workspace-write-transport'
import { listAllAgentModelOptions } from '../api'
import { usePrivateAgentQuery } from '../queries'
import { ModelPickerItem } from './model-picker-item'

export function AgentModelField(props: {
  purpose?: 'agent' | 'knowledge'
  compact?: boolean
  showLabel?: boolean
  workspaceId: string
  session: WorkspaceWriteSession
  value: string
  verified: boolean
  disabled: boolean
  invalid: boolean
  onChange: (value: string) => void
  onAccessLost: () => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const id = useId()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [restricted, setRestricted] = useState(false)
  const options = usePrivateAgentQuery(
    ['model-options-all', props.workspaceId],
    props.session,
    props.verified,
    (signal) => listAllAgentModelOptions(props.workspaceId, signal),
    open ? 30000 : false
  )
  useEffect(() => {
    if (options.data?.kind === 'unavailable') props.onAccessLost()
  }, [options.data, props])
  const live =
    options.isFetchedAfterMount &&
    !options.isError &&
    options.data?.kind === 'ready'
  const items =
    live && options.data?.kind === 'ready' ? options.data.data.items : []
  const term = search.trim().toLocaleLowerCase()
  const matches = items.filter((item) =>
    `${item.model} ${item.description}`.toLocaleLowerCase().includes(term)
  )
  const selectable = matches.filter((item) => item.available)
  const limited = matches.filter((item) => !item.available)
  const visible = restricted ? limited : selectable
  const selected = items.find((item) => item.model === props.value)
  const openChange = (next: boolean) => {
    setOpen(next)
    if (next) {
      setSearch('')
      setRestricted(false)
      void options.refetch()
    }
  }
  return (
    <Field data-invalid={props.invalid}>
      <FieldLabel
        htmlFor={id}
        className={props.compact && !props.showLabel ? 'sr-only' : undefined}
      >
        {t('Model')}
      </FieldLabel>
      <Dialog
        open={open && props.verified}
        onOpenChange={openChange}
        title={t('Choose a model')}
        description={t(
          props.purpose === 'knowledge'
            ? 'Choose a model to answer questions using your knowledge sources.'
            : 'Compare model introductions and choose the model for this Agent.'
        )}
        contentClassName='sm:max-w-3xl'
        contentHeight='min(64dvh, 620px)'
        trigger={
          <Button
            id={id}
            type='button'
            variant='outline'
            disabled={props.disabled}
            aria-invalid={props.invalid}
            className={cn(
              'h-auto min-h-14 w-full justify-between gap-3 px-4 py-3 text-left whitespace-normal',
              props.compact && 'min-h-11 py-2'
            )}
          >
            <span className='min-w-0'>
              <span
                className={props.compact ? 'block truncate' : 'block break-all'}
                title={props.compact ? props.value : undefined}
              >
                {props.value || t('Choose a model')}
              </span>
              {!props.compact && (
                <span className='text-muted-foreground mt-1 block text-xs font-normal'>
                  {t('View models and introductions')}
                </span>
              )}
            </span>
            <ChevronDown aria-hidden='true' className='size-4 shrink-0' />
          </Button>
        }
        footer={
          <p className='text-muted-foreground w-full text-xs leading-relaxed'>
            {t(
              'Model access and your personal wallet balance are checked when you send a task.'
            )}
          </p>
        }
      >
        <div className='bg-background sticky top-0 z-10 space-y-3 pb-4'>
          <div className='relative'>
            <Search
              className='text-muted-foreground pointer-events-none absolute top-3.5 left-3 size-4'
              aria-hidden='true'
            />
            <Input
              aria-label={t('Search models')}
              placeholder={t('Search by model name or introduction')}
              value={search}
              maxLength={128}
              className='h-11 pl-10'
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.preventDefault()
              }}
            />
          </div>
          <div
            role='group'
            aria-label={t('Model availability')}
            className='flex flex-wrap gap-2'
          >
            <Button
              type='button'
              variant={restricted ? 'ghost' : 'secondary'}
              aria-pressed={!restricted}
              onClick={() => setRestricted(false)}
              className='min-h-10'
            >
              {t('Selectable models')}{' '}
              <span className='text-muted-foreground tabular-nums'>
                {formatNumber(selectable.length, locale)}
              </span>
            </Button>
            <Button
              type='button'
              variant={restricted ? 'secondary' : 'ghost'}
              aria-pressed={restricted}
              onClick={() => setRestricted(true)}
              className='min-h-10'
            >
              {t('Other models')}{' '}
              <span className='text-muted-foreground tabular-nums'>
                {formatNumber(limited.length, locale)}
              </span>
            </Button>
          </div>
        </div>
        {options.isError ? (
          <EmptyState
            title={t('Unable to load models.')}
            description={t(
              'Retry to refresh the current workspace model catalog.'
            )}
            action={
              <Button
                type='button'
                variant='outline'
                onClick={() => void options.refetch()}
              >
                {t('Retry')}
              </Button>
            }
          />
        ) : null}
        {!live && options.isFetching ? (
          <LoadingState message={t('Loading models...')} />
        ) : null}
        {live && visible.length === 0 ? (
          <EmptyState
            icon={Search}
            title={
              search
                ? t('No models match your search.')
                : t('No models in this view')
            }
            description={t(
              'Try another search or check Other models for configuration requirements.'
            )}
          />
        ) : null}
        {live && (
          <div className='divide-border divide-y' aria-label={t('Models')}>
            {visible.map((item) => (
              <ModelPickerItem
                key={item.model}
                item={item}
                selected={item.model === props.value}
                disabled={props.disabled || options.isFetching}
                onSelect={() => {
                  props.onChange(item.model)
                  setOpen(false)
                }}
              />
            ))}
          </div>
        )}
      </Dialog>
      {selected && !props.compact && (
        <FieldDescription
          className={cn(
            !selected.available && 'text-amber-700 dark:text-amber-300'
          )}
        >
          {selected.available ? (
            <span className='inline-flex items-center gap-1.5'>
              <Check className='size-3.5' aria-hidden='true' />
              {t(
                props.purpose === 'knowledge'
                  ? 'Ready to answer'
                  : 'Ready for this Agent'
              )}
            </span>
          ) : (
            t(
              'This model needs configuration. Open the model picker to see why.'
            )
          )}
        </FieldDescription>
      )}
    </Field>
  )
}
