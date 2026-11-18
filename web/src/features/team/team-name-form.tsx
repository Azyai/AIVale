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
import { zodResolver } from '@hookform/resolvers/zod'
import { useId, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { createServerError, getServerErrorMessage } from '@/lib/server-error-message'

import { updateTeamName } from './api'
import { teamNameSchema, type TeamNameValues } from './lib/team-name'

export function TeamNameForm(props: {
  name: string
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const saving = useRef(false)
  const form = useForm<TeamNameValues>({
    resolver: zodResolver(teamNameSchema),
    defaultValues: { name: props.name },
  })
  const { errors, isSubmitting } = form.formState

  const submit = form.handleSubmit(async (values) => {
    if (saving.current) return
    if (values.name === props.name) {
      props.onClose()
      return
    }
    saving.current = true
    try {
      const result = await updateTeamName(values)
      if (!result?.success) throw createServerError(result, t('Request failed'))
      toast.success(t('Updated successfully'))
      props.onSaved()
      props.onClose()
    } catch (error) {
      form.setError('root.server', {
        message: getServerErrorMessage(error, t('Request failed')),
      })
    } finally {
      saving.current = false
    }
  })

  return (
    <form noValidate onSubmit={submit} className='w-full max-w-md'>
      <FieldGroup className='gap-2'>
        <Field data-invalid={Boolean(errors.name)} data-disabled={isSubmitting}>
          <FieldLabel htmlFor={id}>{t('Name')}</FieldLabel>
          <Input
            {...form.register('name')}
            id={id}
            autoFocus
            required
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? `${id}-error` : undefined}
          />
          <FieldError id={`${id}-error`}>
            {errors.name?.message && t(errors.name.message)}
          </FieldError>
        </Field>
        <FieldError>{errors.root?.server?.message}</FieldError>
        <div className='flex flex-wrap gap-2'>
          <Button type='submit' size='sm' disabled={isSubmitting}>
            {t('Save changes')}
          </Button>
          <Button type='button' size='sm' variant='ghost' disabled={isSubmitting} onClick={props.onClose}>
            {t('Cancel')}
          </Button>
        </div>
      </FieldGroup>
    </form>
  )
}
