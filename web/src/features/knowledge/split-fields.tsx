import { useId } from 'react'
import type { UseFormReturn } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'

import {
  childChunkSizeSchema,
  defaultSplitOptions,
  type SplitOptions,
} from './schemas'
import { useSplitModes } from './use-split-modes'

export function SplitFields(props: {
  form: UseFormReturn<SplitOptions>
  disabled: boolean
}) {
  const { t } = useTranslation()
  const id = useId()
  const modes = useSplitModes()
  const mode = props.form.watch('split_mode')
  const errors = props.form.formState.errors
  return (
    <div className='knowledge-split-fields'>
      <Field>
        <FieldLabel htmlFor={`${id}-mode`}>
          {t('Splitting strategy')}
        </FieldLabel>
        <NativeSelect
          id={`${id}-mode`}
          className='w-full'
          disabled={props.disabled}
          {...props.form.register('split_mode', {
            onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
              if (event.target.value === 'parent_child') return
              const childSize = props.form.getValues('child_chunk_size')
              if (!childChunkSizeSchema.safeParse(childSize).success) {
                props.form.setValue(
                  'child_chunk_size',
                  defaultSplitOptions.child_chunk_size
                )
              }
            },
          })}
        >
          {modes.map((item) => (
            <NativeSelectOption key={item.value} value={item.value}>
              {item.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <FieldDescription>
          {modes.find((item) => item.value === mode)?.description}
        </FieldDescription>
      </Field>
      <div className='grid gap-4 sm:grid-cols-2'>
        <Field data-invalid={Boolean(errors.chunk_size)}>
          <FieldLabel htmlFor={`${id}-size`}>
            {t(mode === 'parent_child' ? 'Parent chunk size' : 'Chunk size')}
          </FieldLabel>
          <Input
            id={`${id}-size`}
            type='number'
            min={100}
            max={2000}
            disabled={props.disabled}
            aria-invalid={Boolean(errors.chunk_size)}
            {...props.form.register('chunk_size', { valueAsNumber: true })}
          />
          <FieldDescription>{t('100–2,000 characters')}</FieldDescription>
          {errors.chunk_size && (
            <FieldError>
              {t('Enter a chunk size from 100 to 2,000 characters.')}
            </FieldError>
          )}
        </Field>
        <Field data-invalid={Boolean(errors.chunk_overlap)}>
          <FieldLabel htmlFor={`${id}-overlap`}>
            {t('Chunk overlap')}
          </FieldLabel>
          <Input
            id={`${id}-overlap`}
            type='number'
            min={0}
            max={400}
            disabled={props.disabled}
            aria-invalid={Boolean(errors.chunk_overlap)}
            {...props.form.register('chunk_overlap', { valueAsNumber: true })}
          />
          <FieldDescription>
            {t('Repeat up to 400 characters between neighboring chunks.')}
          </FieldDescription>
          {errors.chunk_overlap && (
            <FieldError>
              {t('Overlap must be 0–400 and smaller than the retrieved chunk.')}
            </FieldError>
          )}
        </Field>
        {mode === 'parent_child' && (
          <Field data-invalid={Boolean(errors.child_chunk_size)}>
            <FieldLabel htmlFor={`${id}-child`}>
              {t('Child chunk size')}
            </FieldLabel>
            <Input
              id={`${id}-child`}
              type='number'
              min={50}
              max={1000}
              disabled={props.disabled}
              aria-invalid={Boolean(errors.child_chunk_size)}
              {...props.form.register('child_chunk_size', {
                valueAsNumber: true,
              })}
            />
            <FieldDescription>
              {t('50–1,000 characters, smaller than the parent chunk.')}
            </FieldDescription>
            {errors.child_chunk_size && (
              <FieldError>
                {t(
                  'Child chunks must be 50–1,000 characters and smaller than parent chunks.'
                )}
              </FieldError>
            )}
          </Field>
        )}
      </div>
    </div>
  )
}
