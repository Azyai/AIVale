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
import { useId } from 'react'
import { useController, useFormContext } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { Field, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SettingsFormGrid } from '@/features/system-settings/components/settings-form-layout'
import { THEME_PRESETS } from '@/lib/theme-customization'

import type { SiteBrandFormValues } from './schema'

const themeFields = [
  ['preset', 'Theme preset', THEME_PRESETS.map((preset) => [preset.value, preset.name] as const)],
  ['font', 'Font', [['default', 'Default'], ['sans', 'Sans serif'], ['serif', 'Serif']]],
  ['radius', 'Border radius', [['default', 'Default'], ['none', 'None'], ['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large'], ['xl', 'Extra large']]],
  ['scale', 'Interface scale', [['default', 'Default'], ['sm', 'Small'], ['lg', 'Large'], ['xl', 'Extra large']]],
  ['contentLayout', 'Content layout', [['full', 'Full width'], ['centered', 'Centered']]],
] as const

export function SiteThemeFields(props: { disabled: boolean }) {
  const { t } = useTranslation()
  const id = useId()
  const { control } = useFormContext<SiteBrandFormValues>()
  const { field } = useController({ control, name: 'brand.theme_defaults' })

  return <section className='space-y-4 border-t pt-6' aria-labelledby={id}>
    <h3 id={id} className='text-base font-semibold'>{t('Theme defaults')}</h3>
    <p className='text-muted-foreground max-w-prose text-sm'>{t('New visitors start in dark mode. They can choose light mode or follow their device. This site cannot change that default.')}</p>
    <SettingsFormGrid>
      {themeFields.map(([axis, label, options]) => {
        const value = field.value?.[axis] ?? 'inherit'
        const selected = options.find(([key]) => key === value)
        return <Field key={axis}>
          <FieldLabel htmlFor={`${id}-${axis}`}>{t(label)}</FieldLabel>
          <Select value={value} disabled={props.disabled} onValueChange={(next) => {
            if (!next) return
            const overrides = { ...field.value }
            if (next === 'inherit') delete overrides[axis]
            else Object.assign(overrides, { [axis]: next })
            field.onChange(overrides)
          }}>
            <SelectTrigger id={`${id}-${axis}`} className='w-full'><SelectValue>{selected ? t(selected[1]) : t('Inherit from platform')}</SelectValue></SelectTrigger>
            <SelectContent>
              <SelectItem value='inherit'>{t('Inherit from platform')}</SelectItem>
              {options.map(([key, text]) => <SelectItem key={key} value={key}>{t(text)}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
      })}
    </SettingsFormGrid>
  </section>
}
