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
import { useId, useState } from 'react'
import type { UseFormReturn } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'

import type { WorkspaceWriteSession } from '../../lib/workspace-write-transport'
import type { AgentEditorValues } from '../form'
import { agentRolePresets, parseAgentRole } from '../role-presets'
import { InstructionSkillsField } from './instruction-skills-field'
import { InstructionWriter } from './instruction-writer'
import { KnowledgeBindingSection } from './knowledge-binding-section'
import { AgentModelField } from './model-field'
import { TemperatureField } from './temperature-field'

export function AgentEditorFields(props: {
  form: UseFormReturn<AgentEditorValues>
  workspaceId: string
  agentId: string
  draftRevision: number
  session: WorkspaceWriteSession
  verified: boolean
  disabled: boolean
  unconfigured: boolean
  onAccessLost: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const form = props.form
  const errors = form.formState.errors
  const model = form.watch('model')
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const advancedInvalid = !!(
    errors.maxOutputTokens ||
    errors.maxSteps ||
    errors.timeoutSeconds ||
    errors.maxCostQuota ||
    errors.instructionSkills ||
    errors.inputSchema ||
    errors.outputSchema
  )
  const instructions = form.watch('instructions')
  return (
    <FieldGroup className='gap-8'>
      <AgentModelField
        compact
        showLabel
        workspaceId={props.workspaceId}
        session={props.session}
        value={model}
        verified={props.verified}
        disabled={props.disabled}
        invalid={Boolean(errors.model)}
        onAccessLost={props.onAccessLost}
        onChange={(value) =>
          form.setValue('model', value, {
            shouldDirty: true,
            shouldValidate: true,
          })
        }
      />
      {errors.model && (
        <FieldError>{t('Choose an available model.')}</FieldError>
      )}

      <Field data-invalid={Boolean(errors.instructions)}>
        <FieldLabel htmlFor={`${id}-instructions`}>
          {t('System prompt')}
        </FieldLabel>
        <div className='mb-2 flex flex-wrap justify-end gap-2'>
          {props.unconfigured && !instructions && (
            <NativeSelect
              aria-label={t('Use role instructions')}
              value=''
              disabled={props.disabled}
              onChange={(event) => {
                const role = parseAgentRole(event.target.value)
                if (!role) return
                form.setValue(
                  'instructions',
                  agentRolePresets[role].instructions,
                  {
                    shouldDirty: true,
                    shouldValidate: true,
                  }
                )
                form.setFocus('instructions')
              }}
            >
              <NativeSelectOption value=''>
                {t('Use role instructions')}
              </NativeSelectOption>
              {Object.values(agentRolePresets).map((role) => (
                <NativeSelectOption key={role.key} value={role.key}>
                  {t(role.titleKey)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}
          <InstructionWriter
            workspaceId={props.workspaceId}
            agentId={props.agentId}
            draftRevision={props.draftRevision}
            session={props.session}
            model={model}
            disabled={props.disabled}
            onApply={(value) =>
              form.setValue('instructions', value, {
                shouldDirty: true,
                shouldValidate: true,
              })
            }
          />
        </div>
        <Textarea
          id={`${id}-instructions`}
          rows={9}
          className='min-h-48 leading-relaxed'
          placeholder={t(
            'Describe its role, the task it should complete, the format of its answer, and what it must avoid.'
          )}
          disabled={props.disabled}
          aria-required='true'
          aria-invalid={Boolean(errors.instructions)}
          {...form.register('instructions')}
        />
        <FieldDescription>
          {t(
            'Describe what this Agent should do and the boundaries it must follow.'
          )}
        </FieldDescription>
        {errors.instructions && (
          <FieldError>
            {t('Enter nonblank instructions of up to 32 KiB.')}
          </FieldError>
        )}
      </Field>
      <TemperatureField
        registration={form.register('temperature')}
        disabled={props.disabled}
        invalid={!!errors.temperature}
      />
      <KnowledgeBindingSection
        workspaceId={props.workspaceId}
        session={props.session}
        value={form.watch('knowledgeBaseIds')}
        verified={props.verified}
        disabled={props.disabled}
        invalid={Boolean(errors.knowledgeBaseIds)}
        onAccessLost={props.onAccessLost}
        onChange={(value) =>
          form.setValue('knowledgeBaseIds', value, {
            shouldDirty: true,
            shouldValidate: true,
          })
        }
      />
      <Collapsible
        open={advancedOpen || advancedInvalid}
        onOpenChange={setAdvancedOpen}
      >
        <CollapsibleTrigger render={<Button type='button' variant='outline' />}>
          {t('Advanced settings')}
        </CollapsibleTrigger>
        <CollapsibleContent className='mt-5 space-y-6'>
          <div>
            <h3 className='mb-3 font-medium'>{t('Skills (optional)')}</h3>
            <InstructionSkillsField
              workspaceId={props.workspaceId}
              value={form.watch('instructionSkills') ?? []}
              disabled={props.disabled}
              invalid={Boolean(errors.instructionSkills)}
              onChange={(value) =>
                form.setValue('instructionSkills', value, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
            />
          </div>
          <FieldSet>
            <FieldLegend>{t('Execution limits')}</FieldLegend>
            <FieldGroup className='gap-5'>
              <div className='grid gap-5 sm:grid-cols-2'>
                {(
                  [
                    [
                      'maxOutputTokens',
                      'Maximum output tokens',
                      '1–1073741823',
                    ],
                    ['maxSteps', 'Step limit', '1–64'],
                    ['timeoutSeconds', 'Timeout (seconds)', '1–300'],
                    ['maxCostQuota', 'Budget limit (quota)', ''],
                  ] as const
                ).map(([field, label, placeholder]) => (
                  <Field key={field} data-invalid={Boolean(errors[field])}>
                    <FieldLabel htmlFor={`${id}-${field}`}>
                      {t(label)}
                    </FieldLabel>
                    <Input
                      id={`${id}-${field}`}
                      inputMode='numeric'
                      placeholder={placeholder}
                      disabled={props.disabled}
                      aria-invalid={Boolean(errors[field])}
                      {...form.register(field)}
                    />
                    {field === 'maxCostQuota' && (
                      <FieldDescription>
                        {t(
                          'Leave blank to use the workspace default. Quota is stored as a whole number.'
                        )}
                      </FieldDescription>
                    )}
                    {errors[field] && (
                      <FieldError>
                        {errors[field]?.type === 'server'
                          ? t('This value was rejected by the server.')
                          : t('Enter a value within the allowed range.')}
                      </FieldError>
                    )}
                  </Field>
                ))}
              </div>
              <FieldDescription>
                {t(
                  'Text Agents use one model call and no tools. Workspace limits also apply.'
                )}
              </FieldDescription>
            </FieldGroup>
          </FieldSet>
          <FieldSet>
            <FieldLegend>{t('Input and output schemas')}</FieldLegend>
            <FieldGroup>
              {(['inputSchema', 'outputSchema'] as const).map((field) => (
                <Field key={field} data-invalid={Boolean(errors[field])}>
                  <FieldLabel htmlFor={`${id}-${field}`}>
                    {field === 'inputSchema'
                      ? t('Input schema')
                      : t('Output schema')}
                  </FieldLabel>
                  <Textarea
                    id={`${id}-${field}`}
                    className='min-h-40 font-mono text-xs'
                    spellCheck={false}
                    rows={7}
                    disabled={props.disabled}
                    aria-invalid={Boolean(errors[field])}
                    {...form.register(field)}
                  />
                  {errors[field] && (
                    <FieldError>
                      {t('Enter a valid inline JSON object.')}
                    </FieldError>
                  )}
                </Field>
              ))}
              <FieldDescription>
                {t(
                  'Use inline JSON schemas. External references and executable expressions are not supported.'
                )}
              </FieldDescription>
            </FieldGroup>
          </FieldSet>
        </CollapsibleContent>
      </Collapsible>
    </FieldGroup>
  )
}
