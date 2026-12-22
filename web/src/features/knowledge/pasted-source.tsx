import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

export function PastedSourceFields(props: {
  title: string
  text: string
  disabled: boolean
  problem?: string
  onTitle: (title: string) => void
  onText: (text: string) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <div className='grid gap-4'>
      <Field>
        <FieldLabel htmlFor={`${id}-name`}>{t('Source name')}</FieldLabel>
        <Input
          id={`${id}-name`}
          value={props.title}
          placeholder={t('Pasted note')}
          maxLength={256}
          disabled={props.disabled}
          onChange={(event) => props.onTitle(event.target.value)}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-text`}>{t('Source text')}</FieldLabel>
        <Textarea
          id={`${id}-text`}
          rows={6}
          value={props.text}
          aria-describedby={`${id}-help`}
          disabled={props.disabled}
          onChange={(event) => props.onText(event.target.value)}
        />
        <FieldDescription id={`${id}-help`}>
          {t('Paste plain text or Markdown, up to 1 MiB.')}
        </FieldDescription>
      </Field>
      {props.problem && <FieldError>{t(props.problem)}</FieldError>}
    </div>
  )
}
