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
import { z } from 'zod'

import { DEFAULT_SITE_THEME, THEME_PRESETS } from '@/lib/theme-customization'

import type { SiteBrand } from './types'

export const EMPTY_SITE_BRAND: SiteBrand = {
  system_name: '',
  logo: '',
  favicon: '',
  home_title: '',
  home_description: '',
  footer_text: '',
  login_title: '',
  login_description: '',
  login_media: '',
  login_tags: '',
}

export const brandAssetSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => {
    if (!value) return true
    if (
      /[\\\s<>?#]/.test(value) ||
      [...value].some((character) => character.charCodeAt(0) < 32)
    ) {
      return false
    }
    if (value.startsWith('/')) {
      return (
        !value.startsWith('//') &&
        !value.includes('..') &&
        !/%(?:2f|5c|2e)/i.test(value)
      )
    }
    try {
      const url = new URL(value)
      return (
        url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash
      )
    } catch {
      return false
    }
  }, 'Use an HTTPS URL or an absolute site path.')

export const siteBrandSchema = z.object({
  system_name: z
    .string()
    .trim()
    .min(1, 'Site display name is required.')
    .max(80),
  logo: brandAssetSchema,
  favicon: brandAssetSchema,
  home_title: z.string().trim().max(160),
  home_description: z.string().trim().max(1000),
  footer_text: z.string().trim().max(500),
  login_title: z.string().trim().max(160),
  login_description: z.string().trim().max(1000),
  login_media: brandAssetSchema,
  login_tags: z.string().trim().max(500),
  theme_defaults: z.object({
    mode: z.enum(['light', 'dark', 'system']),
    preset: z.enum(THEME_PRESETS.map((preset) => preset.value)),
    font: z.enum(['default', 'sans', 'serif']),
    radius: z.enum(['default', 'none', 'sm', 'md', 'lg', 'xl']),
    scale: z.enum(['default', 'sm', 'lg', 'xl']),
    contentLayout: z.enum(['full', 'centered']),
  }),
})

export const siteBrandFormSchema = z.object({
  name: z.string().trim().min(1, 'Site name is required.').max(128),
  brand: siteBrandSchema,
})
export type SiteBrandFormValues = z.infer<typeof siteBrandFormSchema>

export function siteBrandFormValues(
  name: string,
  brand: Partial<SiteBrand>
): SiteBrandFormValues {
  return {
    name,
    brand: {
      ...EMPTY_SITE_BRAND,
      ...brand,
      theme_defaults: { ...DEFAULT_SITE_THEME, ...brand.theme_defaults },
    },
  }
}

export const createSiteSchema = z.object({
  name: z.string().trim().min(1, 'Site name is required.').max(80),
  domain: z
    .string()
    .trim()
    .min(1)
    .max(253)
    .regex(
      /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i,
      'Enter a domain without a scheme, port or path.'
    ),
  admin_username: z.string().trim().min(1).max(20),
  admin_password: z
    .string()
    .min(12, 'Use at least 12 characters for the administrator password.')
    .max(72),
  admin_display_name: z.string().trim().min(1).max(20),
  admin_email: z.union([z.email(), z.literal('')]),
})
