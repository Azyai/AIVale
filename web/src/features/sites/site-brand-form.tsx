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
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { FormNavigationGuard } from '@/features/system-settings/components/form-navigation-guard'
import { SettingsFormGrid } from '@/features/system-settings/components/settings-form-layout'
import { handleServerError } from '@/lib/handle-server-error'
import { THEME_PRESETS } from '@/lib/theme-customization'

import {
  siteBrandFormSchema,
  siteBrandFormValues,
  type SiteBrandFormValues,
} from './schema'
import type { Site } from './types'

const textFields = [
  ['system_name', 'Site display name', false],
  ['logo', 'Logo URL', false],
  ['favicon', 'Favicon URL', false],
  ['home_title', 'Home title', false],
  ['home_description', 'Home description', true],
  ['login_title', 'Login title', false],
  ['login_description', 'Login description', true],
  ['login_media', 'Login image or video URL', false],
  ['login_tags', 'Login tags, one per line', true],
  ['footer_text', 'Footer text', true],
] as const

const themeFields = [
  [
    'mode',
    'Theme mode',
    [
      ['system', 'System'],
      ['light', 'Light'],
      ['dark', 'Dark'],
    ],
  ],
  [
    'preset',
    'Theme preset',
    THEME_PRESETS.map((preset) => [preset.value, preset.name] as const),
  ],
  [
    'font',
    'Font',
    [
      ['default', 'Default'],
      ['sans', 'Sans serif'],
      ['serif', 'Serif'],
    ],
  ],
  [
    'radius',
    'Border radius',
    [
      ['default', 'Default'],
      ['none', 'None'],
      ['sm', 'Small'],
      ['md', 'Medium'],
      ['lg', 'Large'],
      ['xl', 'Extra large'],
    ],
  ],
  [
    'scale',
    'Interface scale',
    [
      ['default', 'Default'],
      ['sm', 'Small'],
      ['lg', 'Large'],
      ['xl', 'Extra large'],
    ],
  ],
  [
    'contentLayout',
    'Content layout',
    [
      ['full', 'Full width'],
      ['centered', 'Centered'],
    ],
  ],
] as const

export function SiteBrandForm({
  site,
  editName = false,
  onSave,
  onSaved,
  onReload,
  onDirtyChange,
  onBusyChange,
}: {
  site: Site
  editName?: boolean
  onSave: (values: SiteBrandFormValues, revision: number) => Promise<Site>
  onSaved: (site: Site) => void
  onReload: () => Promise<Site>
  onDirtyChange?: (dirty: boolean) => void
  onBusyChange?: (busy: boolean) => void
}) {
  const { t } = useTranslation()
  const [revision, setRevision] = useState(site.revision)
  const [conflict, setConflict] = useState(false)
  const [reloading, setReloading] = useState(false)
  const form = useForm<SiteBrandFormValues>({
    resolver: zodResolver(siteBrandFormSchema),
    defaultValues: siteBrandFormValues(site.name, site.brand),
  })
  useEffect(() => {
    onDirtyChange?.(form.formState.isDirty)
  }, [form.formState.isDirty, onDirtyChange])
  useEffect(() => {
    onBusyChange?.(form.formState.isSubmitting)
  }, [form.formState.isSubmitting, onBusyChange])

  async function reload() {
    setReloading(true)
    try {
      const latest = await onReload()
      setRevision(latest.revision)
      form.reset(siteBrandFormValues(latest.name, latest.brand))
      setConflict(false)
    } catch (error) {
      handleServerError(error)
    } finally {
      setReloading(false)
    }
  }

  async function submit(values: SiteBrandFormValues) {
    try {
      const saved = await onSave(values, revision)
      setRevision(saved.revision)
      form.reset(siteBrandFormValues(saved.name, saved.brand))
      onSaved(saved)
      toast.success(t('Site branding saved'))
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 409) {
        setConflict(true)
      }
      handleServerError(error, t('Unable to save site branding'))
    }
  }

  return (
    <Form {...form}>
      <FormNavigationGuard when={form.formState.isDirty} />
      <form className='space-y-8' onSubmit={form.handleSubmit(submit)}>
        <p className='text-muted-foreground max-w-3xl text-sm leading-relaxed'>
          {t(
            'Branding applies only to this domain. Models, usage prices and available menus are managed by the main platform.'
          )}
        </p>
        {conflict && (
          <div
            role='alert'
            className='bg-muted space-y-3 rounded-lg p-4 text-sm'
          >
            <p>
              {t(
                'This site was changed elsewhere. Copy any edits you want to keep, then reload the latest version before saving.'
              )}
            </p>
            <Button
              type='button'
              variant='outline'
              disabled={reloading}
              onClick={() => void reload()}
            >
              {t('Reload latest branding')}
            </Button>
          </div>
        )}
        <fieldset
          disabled={form.formState.isSubmitting}
          className='min-w-0 space-y-8'
        >
          <SettingsFormGrid>
            {editName && (
              <FormField
                control={form.control}
                name='name'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Site name')}</FormLabel>
                    <FormControl>
                      <Input {...field} maxLength={128} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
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
          <p className='text-muted-foreground text-sm'>
            {t(
              'Images use HTTPS URLs or absolute site paths. Footer content is plain text.'
            )}
          </p>
          <section
            className='space-y-5 border-t pt-6'
            aria-label={t('Theme defaults')}
          >
            <h3 className='text-base font-semibold'>{t('Theme defaults')}</h3>
            <SettingsFormGrid>
              {themeFields.map(([name, label, options]) => (
                <FormField
                  key={name}
                  control={form.control}
                  name={`brand.theme_defaults.${name}`}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t(label)}</FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <FormControl>
                          <SelectTrigger className='w-full'>
                            <SelectValue>
                              {t(
                                options.find(
                                  ([value]) => value === field.value
                                )?.[1] ?? field.value
                              )}
                            </SelectValue>
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {options.map(([value, text]) => (
                            <SelectItem key={value} value={value}>
                              {t(text)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ))}
            </SettingsFormGrid>
          </section>
        </fieldset>
        <div className='flex flex-wrap justify-end gap-3 border-t pt-5'>
          <Button
            type='button'
            variant='outline'
            disabled={form.formState.isSubmitting || !form.formState.isDirty}
            onClick={() => form.reset()}
          >
            {t('Reset')}
          </Button>
          <Button
            type='submit'
            disabled={
              form.formState.isSubmitting ||
              !form.formState.isDirty ||
              conflict ||
              reloading
            }
          >
            {form.formState.isSubmitting ? t('Saving...') : t('Save changes')}
          </Button>
        </div>
      </form>
    </Form>
  )
}
