import type { UseFormReturn } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from '@/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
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
import { WalletBillingNote } from '@/features/agent-platform/components/wallet-billing-note'

import { agentRolePresets, parseAgentRole } from '../../agents/role-presets'
import type { RunDebugValues } from '../hooks/use-run-admission'

export function DebugRunFields(props: {
  form: UseFormReturn<RunDebugValues>
  disabled: boolean
  currentVersionId?: string | null
  publishedOnly?: boolean
}) {
  const { t } = useTranslation()
  const mode = props.form.watch('mode')
  const inputFormat = props.form.watch('inputFormat')
  const errors = props.form.formState.errors
  let inputHelp =
    inputFormat === 'text'
      ? t(
          'Enter your question directly. It is sent as the text field of a JSON object; the full input must fit within 32 KiB.'
        )
      : t(
          'Enter a JSON object of up to 32 KiB. Input stays in this page and is sent only when you run.'
        )
  if (props.publishedOnly) {
    inputHelp = t(
      'Each task runs independently using the published Agent. Previous messages are not included.'
    )
  }
  return (
    <FieldGroup>
      {!props.publishedOnly && (
        <Field data-disabled={props.disabled}>
          <FieldTitle id='agent-run-mode'>{t('Run configuration')}</FieldTitle>
          <ToggleGroup
            aria-labelledby='agent-run-mode'
            variant='outline'
            disabled={props.disabled}
            value={[mode]}
            onValueChange={(values) => {
              const next = values[0]
              if (next === 'debug' || next === 'production') {
                props.form.setValue('mode', next, { shouldDirty: true })
              }
            }}
          >
            <ToggleGroupItem value='debug'>{t('Saved draft')}</ToggleGroupItem>
            <ToggleGroupItem
              value='production'
              disabled={!props.currentVersionId}
            >
              {t('Published version')}
            </ToggleGroupItem>
          </ToggleGroup>
          <FieldDescription>
            {mode === 'debug'
              ? t(
                  'Debugging freezes this saved revision without publishing it.'
                )
              : t('This run uses the current published version shown below.')}
          </FieldDescription>
          {mode === 'production' && props.currentVersionId && (
            <p className='text-muted-foreground font-mono text-xs [overflow-wrap:anywhere]'>
              {props.currentVersionId}
            </p>
          )}
        </Field>
      )}
      <WalletBillingNote />
      <Field
        data-invalid={Boolean(errors.input)}
        data-disabled={props.disabled}
      >
        {!props.publishedOnly && (
          <>
            <FieldTitle id='agent-run-input-format'>
              {t('Input format')}
            </FieldTitle>
            <ToggleGroup
              aria-labelledby='agent-run-input-format'
              variant='outline'
              disabled={props.disabled}
              value={[inputFormat]}
              onValueChange={(values) => {
                const next = values[0]
                if (next === 'text' || next === 'json') {
                  props.form.setValue('inputFormat', next, {
                    shouldDirty: true,
                  })
                  props.form.clearErrors('input')
                }
              }}
            >
              <ToggleGroupItem value='text'>{t('Plain text')}</ToggleGroupItem>
              <ToggleGroupItem value='json'>JSON</ToggleGroupItem>
            </ToggleGroup>
          </>
        )}
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <FieldLabel htmlFor='agent-run-input'>
            {inputFormat === 'text'
              ? t('Your question or task')
              : t('Run input (JSON object)')}
          </FieldLabel>
          {inputFormat === 'text' && (
            <NativeSelect
              size='sm'
              className='max-w-full'
              aria-label={t('Use an example task')}
              disabled={props.disabled || !!props.form.watch('input').trim()}
              value=''
              onChange={(event) => {
                const role = parseAgentRole(event.target.value)
                if (!role || props.form.getValues('input').trim()) return
                props.form.setValue('input', agentRolePresets[role].example, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
                props.form.setFocus('input')
              }}
            >
              <NativeSelectOption disabled value=''>
                {t('Use an example task')}
              </NativeSelectOption>
              {Object.values(agentRolePresets).map((role) => (
                <NativeSelectOption key={role.key} value={role.key}>
                  {t(role.titleKey)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}
        </div>
        <Textarea
          id='agent-run-input'
          rows={props.publishedOnly ? 4 : 8}
          placeholder={
            props.publishedOnly
              ? t('Describe what you need, or paste the material to work with…')
              : undefined
          }
          spellCheck={false}
          className={
            inputFormat === 'json'
              ? 'font-mono'
              : 'min-h-28 resize-y leading-relaxed'
          }
          disabled={props.disabled}
          aria-invalid={Boolean(errors.input)}
          aria-describedby='agent-run-input-help'
          {...props.form.register('input')}
        />
        <FieldDescription id='agent-run-input-help'>
          {inputHelp}
        </FieldDescription>
        {errors.input && (
          <FieldError>
            {inputFormat === 'text'
              ? t('Enter a question that fits within the 32 KiB input limit.')
              : t('Enter a valid JSON object of 1 to 32768 UTF-8 bytes.')}
          </FieldError>
        )}
      </Field>
    </FieldGroup>
  )
}
