import { useId } from 'react'
import type { UseFormRegisterReturn } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'

export function TemperatureField(props: {
  registration: UseFormRegisterReturn<'temperature'>
  disabled: boolean
  invalid: boolean
}) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <Field data-invalid={props.invalid}>
      <FieldLabel htmlFor={id}>{t('Temperature (optional)')}</FieldLabel>
      <Input
        id={id}
        inputMode='decimal'
        className='max-w-36'
        disabled={props.disabled}
        placeholder={t('Model default')}
        aria-describedby={`${id}-help`}
        aria-invalid={props.invalid}
        {...props.registration}
      />
      <FieldDescription id={`${id}-help`}>
        {t('Use 0–2. Lower values give more consistent answers.')}
      </FieldDescription>
      {props.invalid && (
        <FieldError>{t('Enter a value within the allowed range.')}</FieldError>
      )}
    </Field>
  )
}
