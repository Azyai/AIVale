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
import { BookOpen, ChevronDown, Plus, X } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import {
  FieldDescription,
  FieldError,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'

import type { StudioResource } from '../../library/catalog'
import { useResources } from '../../library/queries'
import type { InstructionSkill } from '../schemas'

import './instruction-skills.css'

function snapshot(resource: StudioResource): InstructionSkill {
  return {
    id: resource.id,
    name: resource.name,
    version: resource.version,
    instruction: resource.instruction ?? '',
  }
}

export function InstructionSkillsField(props: {
  value: InstructionSkill[]
  disabled: boolean
  invalid: boolean
  onChange: (value: InstructionSkill[]) => void
  workspaceId: string
}) {
  const { t } = useTranslation()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const resources = useResources({
    kind: 'skill',
    workspaceId: props.workspaceId,
    scope: 'available',
    q: search.trim(),
  })
  const ready = resources.isSuccess && resources.isFetchedAfterMount
  const catalog = (ready ? (resources.data ?? []) : []).filter(
    (item) => item.instruction
  )
  const term = search.trim().toLocaleLowerCase()
  const matches = catalog.filter((item) =>
    [item.name, t(item.name), item.description, t(item.description)].some(
      (text) => text.toLocaleLowerCase().includes(term)
    )
  )
  return (
    <FieldSet className='agent-instruction-skills'>
      <FieldLegend className='agent-skills-heading'>
        <span>{t('Instruction Skills')}</span>
        <span aria-label={t('Selected Skills')}>{props.value.length} / 4</span>
      </FieldLegend>
      <FieldDescription>
        {t(
          'Give this Agent reusable ways to research, write and review. Skills are saved with each version and used in the same model call.'
        )}
      </FieldDescription>
      {props.value.length === 0 && (
        <p className='agent-skills-empty'>
          {t(
            'No Skills attached. Add a specialty without rewriting your instructions.'
          )}
        </p>
      )}
      <div className='agent-skills-selected'>
        {props.value.map((skill) => {
          const current = catalog.find((item) => item.id === skill.id)
          const outdated =
            current &&
            (current.version !== skill.version ||
              current.name !== skill.name ||
              current.instruction !== skill.instruction)
          return (
            <Collapsible key={skill.id} className='agent-skill-row'>
              <div className='agent-skill-title'>
                <BookOpen size={18} aria-hidden='true' />
                <div>
                  <strong>{t(skill.name)}</strong>
                  <span>
                    {t('Skill version {{version}}', { version: skill.version })}
                  </span>
                </div>
                <CollapsibleTrigger
                  render={<Button type='button' variant='ghost' size='sm' />}
                  aria-label={t('Read {{skill}} instructions', {
                    skill: t(skill.name),
                  })}
                >
                  <ChevronDown size={16} />
                  {t('Details')}
                </CollapsibleTrigger>
                <Button
                  type='button'
                  variant='ghost'
                  size='icon'
                  disabled={props.disabled}
                  aria-label={t('Remove {{skill}}', { skill: t(skill.name) })}
                  onClick={() =>
                    props.onChange(
                      props.value.filter((item) => item.id !== skill.id)
                    )
                  }
                >
                  <X size={16} />
                </Button>
              </div>
              {outdated && (
                <div className='agent-skill-update'>
                  <p>
                    {t(
                      'This saved Skill differs from the current library. Review the current content before saving or publishing.'
                    )}
                  </p>
                  {current && (
                    <Button
                      type='button'
                      variant='outline'
                      size='sm'
                      disabled={props.disabled}
                      onClick={() => {
                        setSearch(t(current.name))
                        setOpen(true)
                      }}
                    >
                      {t('Review library version')}
                    </Button>
                  )}
                </div>
              )}
              <CollapsibleContent>
                <pre className='agent-skill-instructions'>
                  {skill.instruction}
                </pre>
              </CollapsibleContent>
            </Collapsible>
          )
        })}
      </div>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger
          render={<Button type='button' variant='outline' />}
          disabled={props.disabled}
        >
          <Plus size={16} />
          {t('Browse Skills')}
        </CollapsibleTrigger>
        <CollapsibleContent className='agent-skills-browser'>
          {!ready && !resources.isError && (
            <LoadingState
              inline
              size='sm'
              message={t('Loading resources...')}
            />
          )}
          {resources.isError && (
            <ErrorState
              className='min-h-0'
              title={t('Unable to load resources')}
              onRetry={() => {
                void resources.refetch()
              }}
            />
          )}
          <Input
            id={id}
            aria-label={t('Search instruction Skills')}
            placeholder={t('Search by specialty or task')}
            value={search}
            maxLength={32}
            onChange={(event) => setSearch(event.target.value)}
            disabled={props.disabled}
          />
          <div
            className='agent-skills-results'
            aria-label={t('Available instruction Skills')}
          >
            {ready && matches.length === 0 && (
              <p className='agent-skills-empty'>
                {t(
                  'No Skills match this search. Try a different task or specialty.'
                )}
              </p>
            )}
            {matches.map((item) => {
              const selected = props.value.find((skill) => skill.id === item.id)
              const changed =
                selected &&
                (selected.version !== item.version ||
                  selected.instruction !== item.instruction ||
                  selected.name !== item.name)
              return (
                <Collapsible key={item.id} className='agent-skill-option'>
                  <div className='agent-skill-option-heading'>
                    <label>
                      <Checkbox
                        checked={Boolean(selected)}
                        disabled={
                          props.disabled ||
                          !ready ||
                          (!selected && props.value.length >= 4)
                        }
                        onCheckedChange={(checked) =>
                          props.onChange(
                            checked
                              ? [...props.value, snapshot(item)]
                              : props.value.filter(
                                  (skill) => skill.id !== item.id
                                )
                          )
                        }
                      />
                      <span>
                        <strong>{t(item.name)}</strong>
                        <small>{t(item.description)}</small>
                        <small>
                          {t(
                            item.origin === 'community'
                              ? 'Community'
                              : 'Official'
                          )}{' '}
                          ·{' '}
                          {t(
                            item.visibility === 'private' ? 'Private' : 'Public'
                          )}
                        </small>
                      </span>
                    </label>
                    <CollapsibleTrigger
                      render={
                        <Button type='button' variant='ghost' size='icon' />
                      }
                      aria-label={t('Preview {{skill}}', {
                        skill: t(item.name),
                      })}
                    >
                      <ChevronDown size={16} />
                    </CollapsibleTrigger>
                  </div>
                  <CollapsibleContent>
                    <pre className='agent-skill-instructions'>
                      {item.instruction}
                    </pre>
                    {changed && (
                      <Button
                        type='button'
                        variant='outline'
                        disabled={props.disabled}
                        onClick={() =>
                          props.onChange(
                            props.value.map((skill) =>
                              skill.id === item.id ? snapshot(item) : skill
                            )
                          )
                        }
                      >
                        {t('Use this Skill version')}
                      </Button>
                    )}
                  </CollapsibleContent>
                </Collapsible>
              )
            })}
          </div>
          {ready && resources.hasNextPage && (
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={props.disabled || resources.isFetchingNextPage}
              onClick={() => {
                void resources.fetchNextPage()
              }}
            >
              {t('Load more')}
            </Button>
          )}
          <p className='text-muted-foreground text-xs'>
            {t(
              'These Skills add instructions. They do not connect tools, browse the web or grant MCP access.'
            )}
          </p>
        </CollapsibleContent>
      </Collapsible>
      {props.invalid && (
        <FieldError>
          {t(
            'Choose up to four current Skills and keep combined instructions within 32 KiB.'
          )}
        </FieldError>
      )}
    </FieldSet>
  )
}
