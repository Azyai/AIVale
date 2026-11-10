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
import type { UseFormReturn } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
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

import type {
  RunDebugValues,
  useRunAdmission,
} from '../hooks/use-run-admission'

export function DebugRunFields(props: {
  form: UseFormReturn<RunDebugValues>
  disabled: boolean
  currentVersionId?: string | null
  funding: ReturnType<typeof useRunAdmission>['funding']
  fundingLive: boolean
}) {
  const { t } = useTranslation()
  const mode = props.form.watch('mode')
  const errors = props.form.formState.errors
  return (
    <FieldGroup>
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
            ? t('Debugging freezes this saved revision without publishing it.')
            : t('This run uses the current published version shown below.')}
        </FieldDescription>
        {mode === 'production' && props.currentVersionId && (
          <p className='text-muted-foreground font-mono text-xs [overflow-wrap:anywhere]'>
            {props.currentVersionId}
          </p>
        )}
      </Field>
      <Field
        data-invalid={Boolean(errors.fundingTokenId)}
        data-disabled={props.disabled}
      >
        <FieldLabel htmlFor='agent-run-funding'>
          {t('Funding API Key')}
        </FieldLabel>
        <NativeSelect
          id='agent-run-funding'
          className='w-full'
          disabled={props.disabled || !props.fundingLive}
          aria-invalid={Boolean(errors.fundingTokenId)}
          aria-describedby='agent-run-funding-help'
          {...props.form.register('fundingTokenId')}
        >
          <NativeSelectOption value=''>
            {t('Choose a funding API Key')}
          </NativeSelectOption>
          {props.fundingLive &&
            props.funding.data?.items.map((item) => (
              <NativeSelectOption key={item.id} value={item.id}>
                {item.name}
              </NativeSelectOption>
            ))}
        </NativeSelect>
        <FieldDescription id='agent-run-funding-help'>
          {t('Choose a model API Key from your current team.')}
        </FieldDescription>
        {errors.fundingTokenId && (
          <FieldError>{t('Choose an available funding API Key.')}</FieldError>
        )}
        {props.funding.isFetching && (
          <p role='status' className='text-muted-foreground text-sm'>
            {t('Loading funding API Keys...')}
          </p>
        )}
        {props.funding.isError && (
          <div
            role='alert'
            className='flex flex-wrap items-center gap-2 text-sm'
          >
            <span>{t('Unable to load funding API Keys.')}</span>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              onClick={() => void props.funding.refetch()}
            >
              {t('Retry')}
            </Button>
          </div>
        )}
        {props.fundingLive && props.funding.data?.items.length === 0 && (
          <p role='status' className='text-muted-foreground text-sm'>
            {t(
              'No eligible API Keys were found in the first directory page. Check your team API Keys before running.'
            )}
          </p>
        )}
        {props.fundingLive && props.funding.data?.hasMore && (
          <p className='text-muted-foreground text-sm'>
            {t(
              'Only the first 100 directory entries were checked. Manage your team API Keys to find additional keys.'
            )}
          </p>
        )}
      </Field>
      <Field
        data-invalid={Boolean(errors.input)}
        data-disabled={props.disabled}
      >
        <FieldLabel htmlFor='agent-run-input'>
          {t('Run input (JSON object)')}
        </FieldLabel>
        <Textarea
          id='agent-run-input'
          rows={8}
          spellCheck={false}
          className='font-mono'
          disabled={props.disabled}
          aria-invalid={Boolean(errors.input)}
          aria-describedby='agent-run-input-help'
          {...props.form.register('input')}
        />
        <FieldDescription id='agent-run-input-help'>
          {t(
            'Enter a JSON object of up to 32 KiB. Input stays in this page and is sent only when you run.'
          )}
        </FieldDescription>
        {errors.input && (
          <FieldError>
            {t('Enter a valid JSON object of 1 to 32768 UTF-8 bytes.')}
          </FieldError>
        )}
      </Field>
    </FieldGroup>
  )
}
