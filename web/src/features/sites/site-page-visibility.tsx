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
import { useTranslation } from 'react-i18next'

import { Switch } from '@/components/ui/switch'

import { SITE_PAGE_IDS } from './schema'
import type { SiteBrand, SitePageId } from './types'

const PAGE_TITLE_KEYS = {
  aitoken: 'AIToken',
  'model-library': 'Model library',
  workbench: 'Agent workbench',
  'agent-scheduling': 'Resource library',
  datasets: 'Datasets',
  knowledge: 'RAG system',
  compute: 'Compute scheduling platform',
} as const satisfies Record<SitePageId, string>

type SitePageVisibilityFieldsProps = {
  value: SiteBrand['page_visibility']
  onChange: (value: SiteBrand['page_visibility']) => void
  disabled?: boolean
}

export function SitePageVisibilityFields({
  value,
  onChange,
  disabled,
}: SitePageVisibilityFieldsProps) {
  const { t } = useTranslation()
  const groupId = useId()
  return (
    <div className='grid gap-3 sm:grid-cols-2'>
      {SITE_PAGE_IDS.map((page) => {
        const inputId = `${groupId}-${page}`
        return (
          <div
            key={page}
            className='bg-muted/30 flex min-h-14 items-center justify-between gap-4 rounded-lg border px-4 py-3'
          >
            <label
              htmlFor={inputId}
              className='flex-1 cursor-pointer text-sm font-medium'
            >
              {t(PAGE_TITLE_KEYS[page])}
            </label>
            <Switch
              id={inputId}
              checked={value?.[page] !== false}
              disabled={disabled}
              onCheckedChange={(checked) => {
                const next = { ...value }
                if (checked) delete next[page]
                else next[page] = false
                onChange(next)
              }}
              aria-label={t(PAGE_TITLE_KEYS[page])}
            />
          </div>
        )
      })}
    </div>
  )
}
