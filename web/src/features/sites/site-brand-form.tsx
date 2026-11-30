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
import { isAxiosError } from 'axios'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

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
import { Textarea } from '@/components/ui/textarea'
import { FormNavigationGuard } from '@/features/system-settings/components/form-navigation-guard'
import { SettingsFormGrid } from '@/features/system-settings/components/settings-form-layout'
import {
  handleServerError,
  markServerErrorHandled,
} from '@/lib/handle-server-error'
import { getServerErrorMessage } from '@/lib/server-error-message'

import { BrandImageField } from './brand-image-field'
import {
  siteBrandFormSchema,
  siteBrandFormValues,
  type SiteBrandFormValues,
} from './schema'
import { SitePageVisibilityFields } from './site-page-visibility'
import { SiteThemeFields } from './site-theme-fields'
import {
  brandImageKinds,
  type BrandImageDraft,
  type BrandImageFiles,
  type BrandImageKind,
  type Site,
} from './types'

const textFields = [
  ['home_title', 'Home title', false],
  ['home_description', 'Home description', true],
  ['login_title', 'Login title', false],
  ['login_description', 'Login description', true],
  ['login_tags', 'Login tags, one per line', true],
  ['footer_text', 'Footer text', true],
] as const

type SiteBrandFormProps = {
  site: Site
  editName?: boolean
  editDomain?: boolean
  editPageVisibility?: boolean
  onSave: (
    values: SiteBrandFormValues,
    revision: number,
    files: BrandImageFiles
  ) => Promise<Site>
  onSaved: (site: Site) => void
  onReload: () => Promise<Site>
  onDirtyChange?: (dirty: boolean) => void
  onBusyChange?: (busy: boolean) => void
}

export function SiteBrandForm(props: SiteBrandFormProps) {
  const { t } = useTranslation()
  const [base, setBase] = useState(props.site)
  const [drafts, setDrafts] = useState<
    Partial<Record<BrandImageKind, BrandImageDraft>>
  >({})
  const [checking, setChecking] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [reloading, setReloading] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const formDomain = props.editDomain ? base.domain : undefined
  const form = useForm<SiteBrandFormValues>({
    resolver: zodResolver(siteBrandFormSchema),
    defaultValues: siteBrandFormValues(base.name, base.brand, formDomain),
  })
  const { isDirty, isSubmitting, dirtyFields } = form.formState
  const dirty =
    isDirty || brandImageKinds.some((kind) => drafts[kind] !== undefined)
  const busy = isSubmitting || reloading || checking
  const { onDirtyChange, onBusyChange } = props
  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])
  useEffect(() => {
    onBusyChange?.(busy)
  }, [busy, onBusyChange])

  async function reload() {
    setReloading(true)
    try {
      const latest = await props.onReload()
      setBase(latest)
      const current = form.getValues()
      form.reset(
        siteBrandFormValues(
          latest.name,
          latest.brand,
          props.editDomain ? latest.domain : undefined
        )
      )
      // Rebase only the user's edits, not stale values for untouched fields or images.
      if (dirtyFields.name)
        form.setValue('name', current.name, { shouldDirty: true })
      if (props.editDomain && dirtyFields.domain)
        form.setValue('domain', current.domain, { shouldDirty: true })
      for (const key of [
        'system_name',
        ...textFields.map(([name]) => name),
      ] as const) {
        if (dirtyFields.brand?.[key])
          form.setValue(`brand.${key}`, current.brand[key], {
            shouldDirty: true,
          })
      }
      const theme = { ...latest.brand.theme_defaults }
      for (const axis of [
        'preset',
        'font',
        'radius',
        'scale',
        'contentLayout',
      ] as const) {
        if (
          current.brand.theme_defaults?.[axis] ===
          base.brand.theme_defaults?.[axis]
        )
          continue
        const value = current.brand.theme_defaults?.[axis]
        if (value) Object.assign(theme, { [axis]: value })
        else delete theme[axis]
      }
      if (dirtyFields.brand?.theme_defaults)
        form.setValue('brand.theme_defaults', theme, { shouldDirty: true })
      if (props.editPageVisibility && dirtyFields.brand?.page_visibility)
        form.setValue('brand.page_visibility', current.brand.page_visibility, {
          shouldDirty: true,
        })
      setConflict(false)
      setSaveError(null)
    } catch (error) {
      handleServerError(error)
    } finally {
      setReloading(false)
    }
  }

  async function submit(values: SiteBrandFormValues) {
    if (checking || reloading || conflict || !dirty) return
    setSaveError(null)
    const brand = { ...values.brand }
    if (!Object.keys(brand.theme_defaults ?? {}).length)
      delete brand.theme_defaults
    if (!props.editPageVisibility || !dirtyFields.brand?.page_visibility)
      delete brand.page_visibility
    const files: BrandImageFiles = {}
    for (const kind of brandImageKinds) {
      const draft = drafts[kind]
      brand[kind] = draft === null ? '' : base.brand[kind]
      if (draft) files[kind] = draft
    }
    const payload = { ...values, brand }
    if (!props.editDomain) delete payload.domain
    try {
      const saved = await props.onSave(payload, base.revision, files)
      setBase(saved)
      setDrafts({})
      form.reset(
        siteBrandFormValues(
          saved.name,
          saved.brand,
          props.editDomain ? saved.domain : undefined
        )
      )
      props.onSaved(saved)
      toast.success(t('Site branding saved'))
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 409) {
        if (error.response.data?.code === 'SITE_DOMAIN_TAKEN') {
          form.setError('domain', {
            message: t('This domain is already in use.'),
          })
        } else {
          setConflict(true)
        }
        markServerErrorHandled(error)
        return
      }
      // Present the failure at the top of the editor instead of a detached toast.
      setSaveError(
        getServerErrorMessage(error, t('Unable to save site branding'))
      )
      markServerErrorHandled(error)
    }
  }

  const labels = {
    logo: t('Logo'),
    favicon: t('Browser icon'),
    login_media: t('Login panel media'),
  }
  return (
    <Form {...form}>
      <FormNavigationGuard when={dirty} />
      <form className='space-y-6' onSubmit={form.handleSubmit(submit)}>
        <header className='space-y-1.5'>
          <h3 className='text-base font-semibold break-words'>
            {t('Branding for {{name}}', { name: base.name })}
          </h3>
          <p className='text-muted-foreground text-sm break-all'>
            {t('Site domain')}: {base.domain}
          </p>
          <p className='text-muted-foreground max-w-prose text-sm'>
            {t(
              'Branding applies only to this domain. Models, usage prices and available menus are managed by the main platform.'
            )}
          </p>
        </header>
        {saveError && (
          <div
            role='alert'
            className='border-destructive/50 bg-background/95 text-destructive sticky top-0 z-10 rounded-lg border px-4 py-3 text-sm break-words shadow-sm backdrop-blur'
          >
            {saveError}
          </div>
        )}
        {conflict && (
          <div
            role='alert'
            className='bg-muted space-y-3 rounded-lg p-4 text-sm'
          >
            <p>
              {t(
                'This site was changed elsewhere. Reload the published version and review your edits before saving again. Your selected files will be kept.'
              )}
            </p>
            <Button
              type='button'
              variant='outline'
              disabled={busy}
              onClick={() => void reload()}
            >
              {t('Reload latest branding')}
            </Button>
          </div>
        )}
        <fieldset disabled={busy} className='min-w-0 space-y-6'>
          <SettingsFormGrid>
            {props.editName && (
              <FormField
                control={form.control}
                name='name'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Site name')}</FormLabel>
                    <FormControl>
                      <Input {...field} maxLength={128} />
                    </FormControl>
                    <FormDescription>
                      {t('Used by the platform to identify this site.')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            {props.editDomain && (
              <FormField
                control={form.control}
                name='domain'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Site domain')}</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        maxLength={253}
                        autoComplete='off'
                        spellCheck={false}
                      />
                    </FormControl>
                    <FormDescription>
                      {t(
                        'Enter only the domain, for example ai.example.com. Configure its DNS and HTTPS before opening it to users.'
                      )}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            <FormField
              control={form.control}
              name='brand.system_name'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Site display name')}</FormLabel>
                  <FormControl>
                    <Input {...field} maxLength={80} />
                  </FormControl>
                  <FormDescription>
                    {t('The name visitors see on this domain.')}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </SettingsFormGrid>
          <SettingsFormGrid className='border-y py-6'>
            {brandImageKinds.map((kind) => (
              <BrandImageField
                key={kind}
                kind={kind}
                label={labels[kind]}
                published={base.brand[kind]}
                draft={drafts[kind]}
                managedSite={props.editName ? base : undefined}
                disabled={busy}
                onCheckingChange={setChecking}
                onChange={(draft) =>
                  setDrafts((previous) => ({ ...previous, [kind]: draft }))
                }
              />
            ))}
          </SettingsFormGrid>
          <SettingsFormGrid>
            {textFields.map(([name, label, multiline]) => (
              <FormField
                key={name}
                control={form.control}
                name={`brand.${name}`}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t(label)}</FormLabel>
                    <FormControl>
                      {multiline ? (
                        <Textarea {...field} rows={3} />
                      ) : (
                        <Input {...field} />
                      )}
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ))}
          </SettingsFormGrid>
          {props.editPageVisibility && (
            <div className='space-y-1.5'>
              <h4 className='text-sm font-medium'>{t('Visible pages')}</h4>
              <p className='text-muted-foreground text-sm'>
                {t(
                  'Choose which pages are available on this site. Hidden pages return not found for visitors.'
                )}
              </p>
              <FormField
                control={form.control}
                name='brand.page_visibility'
                render={({ field }) => (
                  <SitePageVisibilityFields
                    value={field.value}
                    onChange={field.onChange}
                    disabled={busy}
                  />
                )}
              />
            </div>
          )}
          <SiteThemeFields disabled={busy} />
        </fieldset>
        <div className='flex flex-wrap justify-end gap-3 border-t pt-5'>
          <Button
            type='button'
            variant='outline'
            disabled={busy || !dirty}
            onClick={() => {
              setDrafts({})
              form.reset()
            }}
          >
            {t('Reset')}
          </Button>
          <Button
            type='submit'
            className='h-auto min-h-8 max-w-full py-1.5 [overflow-wrap:anywhere] whitespace-normal'
            disabled={busy || !dirty || conflict}
          >
            {isSubmitting
              ? t('Saving...')
              : t('Save branding for {{name}} ({{domain}})', {
                  name: base.name,
                  domain: base.domain,
                })}
          </Button>
        </div>
      </form>
    </Form>
  )
}
