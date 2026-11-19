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
import { randomUUID } from '@/lib/random-id'
import { zodResolver } from '@hookform/resolvers/zod'
import { isAxiosError } from 'axios'
import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { z } from 'zod'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  SecureVerificationDialog,
  useSecureVerification,
} from '@/features/auth/secure-verification'
import { SettingsFormGrid } from '@/features/system-settings/components/settings-form-layout'
import { markServerErrorHandled } from '@/lib/handle-server-error'
import { ROLE } from '@/lib/roles'
import { AuthOperationError } from '@/lib/secure-verification'
import { getServerErrorMessage } from '@/lib/server-error-message'

import { createSite } from './api'
import { createSiteSchema, EMPTY_SITE_BRAND } from './schema'
import { SitePageVisibilityFields } from './site-page-visibility'
import type { Site } from './types'

type CreateSiteValues = z.infer<typeof createSiteSchema>
const fields = [
  ['name', 'Site name', 'text'],
  ['domain', 'Site domain', 'text'],
  ['admin_username', 'Administrator username', 'text'],
  ['admin_display_name', 'Administrator display name', 'text'],
  ['admin_email', 'Administrator email (optional)', 'email'],
  ['admin_password', 'Administrator password', 'password'],
] as const

export function CreateSiteDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (site: Site) => void
}) {
  const { t } = useTranslation()
  const verification = useSecureVerification()
  const request = useRef<{ payload: string; id: string } | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<CreateSiteValues>({
    resolver: zodResolver(createSiteSchema),
    defaultValues: {
      name: '',
      domain: '',
      admin_username: '',
      admin_display_name: '',
      admin_email: '',
      admin_password: '',
      page_visibility: {},
    },
  })

  async function submit(values: CreateSiteValues) {
    setFormError(null)
    try {
      const proof = await verification.requestVerification({
        scope: 'admin.user.create',
        context: { role: ROLE.ADMIN },
        title: t('Verify to create administrator'),
        description: t(
          'Confirm your identity before creating an administrator account.'
        ),
      })
      if (!proof) return
      // Page visibility is persisted inside the brand; the site payload itself
      // rejects unknown fields.
      const { page_visibility, ...siteFields } = values
      const payload = JSON.stringify(values)
      const requestId =
        request.current?.payload === payload
          ? request.current.id
          : randomUUID()
      request.current = { payload, id: requestId }
      const site = await createSite(
        {
          ...siteFields,
          request_id: requestId,
          brand: {
            ...EMPTY_SITE_BRAND,
            system_name: values.name,
            home_title: values.name,
            page_visibility: page_visibility ?? {},
          },
        },
        proof.proof_token
      )
      form.reset()
      request.current = null
      toast.success(t('Site created'))
      onCreated(site)
      onClose()
    } catch (error) {
      if (
        isAxiosError(error) &&
        error.response?.data?.code === 'SITE_DOMAIN_TAKEN'
      ) {
        form.setError('domain', { message: 'This domain is already in use.' })
        markServerErrorHandled(error)
        return
      }
      const resolved = AuthOperationError.from(error)
      // Present the failure inside the dialog instead of a detached toast.
      setFormError(
        getServerErrorMessage(resolved, t('Unable to create site'))
      )
      markServerErrorHandled(resolved)
    }
  }

  return (
    <>
      <Dialog
        open={!verification.isActive}
        onOpenChange={(open) => {
          if (!open && !form.formState.isSubmitting) onClose()
        }}
        title={t('Create managed site')}
        description={t(
          'Create a dedicated domain and a new organization administrator with a zero-balance wallet.'
        )}
        footer={
          <>
            <Button
              variant='outline'
              disabled={form.formState.isSubmitting}
              onClick={onClose}
            >
              {t('Cancel')}
            </Button>
            <Button
              type='submit'
              form='create-site-form'
              disabled={form.formState.isSubmitting}
            >
              {form.formState.isSubmitting
                ? t('Creating...')
                : t('Create site')}
            </Button>
          </>
        }
      >
        <Form {...form}>
          <form
            id='create-site-form'
            onSubmit={form.handleSubmit(submit)}
            className='space-y-5'
          >
            {formError ? (
              <div
                role='alert'
                className='border-destructive/40 bg-destructive/10 text-destructive rounded-lg border px-4 py-3 text-sm'
              >
                {formError}
              </div>
            ) : null}
            <fieldset
              disabled={form.formState.isSubmitting}
              className='min-w-0'
            >
              <SettingsFormGrid>
                {fields.map(([name, label, type]) => (
                  <FormField
                    key={name}
                    control={form.control}
                    name={name}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t(label)}</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            type={type}
                            autoComplete={
                              type === 'password' ? 'new-password' : 'off'
                            }
                          />
                        </FormControl>
                        {name === 'name' && <FormDescription>{t('Used by the platform to identify this site. You can set a different public display name after creation.')}</FormDescription>}
                        {name === 'domain' && <FormDescription>{t('Enter only the domain, for example ai.example.com. Configure its DNS and HTTPS before opening it to users.')}</FormDescription>}
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ))}
              </SettingsFormGrid>
            </fieldset>
            <div className='space-y-1.5'>
              <h4 className='text-sm font-medium'>{t('Visible pages')}</h4>
              <p className='text-muted-foreground text-sm'>
                {t(
                  'Choose which pages are available on this site. Hidden pages return not found for visitors.'
                )}
              </p>
              <FormField
                control={form.control}
                name='page_visibility'
                render={({ field }) => (
                  <SitePageVisibilityFields
                    value={field.value}
                    onChange={field.onChange}
                    disabled={form.formState.isSubmitting}
                  />
                )}
              />
            </div>
            <p className='text-muted-foreground text-sm'>
              {t(
                'After you create the site, its brand editor opens so you can add a logo and other images.'
              )}
            </p>
          </form>
        </Form>
      </Dialog>
      <SecureVerificationDialog {...verification.dialogProps} />
    </>
  )
}
