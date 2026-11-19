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

import { THEME_PRESETS } from '@/lib/theme-customization'

import type { SiteBrand, SitePageId } from './types'

export const SITE_PAGE_IDS = [
  'aitoken',
  'model-library',
  'workbench',
  'agent-scheduling',
  'datasets',
  'knowledge',
  'compute',
] as const satisfies readonly SitePageId[]

export const sitePageVisibilitySchema = z
  .partialRecord(z.enum(SITE_PAGE_IDS), z.boolean())
  .optional()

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
  page_visibility: {},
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
  }).partial().optional(),
  page_visibility: sitePageVisibilitySchema,
})

const domainError = 'Enter a domain without a scheme, port or path.'
const hostnamePattern = /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i

export const siteDomainSchema = z
  .string()
  .trim()
  .transform((input, ctx) => {
    const domain = input.replace(/\.$/, '')
    if (domain && !/[\s\p{Cc}/\\:@?#%*]/u.test(domain)) {
      try {
        // Use the browser's IDNA mapping, not its IPv4 or URL repair rules.
        const ascii = new URL(`https://${domain}.invalid`).hostname.slice(0, -'.invalid'.length)
        if (ascii.length <= 253 && hostnamePattern.test(ascii) &&
          !ascii.split('.').some((label) => label.slice(2, 4) === '--' && !label.startsWith('xn--')) &&
          !z.ipv4().safeParse(ascii).success) return ascii
      } catch {
        // Invalid IDNA input is reported alongside the host field below.
      }
    }
    ctx.addIssue({ code: 'custom', message: domainError })
    return z.NEVER
  })

export const siteBrandFormSchema = z.object({
  name: z.string().trim().min(1, 'Site name is required.').max(128),
  domain: siteDomainSchema.optional(),
  brand: siteBrandSchema,
})
export type SiteBrandFormValues = z.infer<typeof siteBrandFormSchema>

export function siteBrandFormValues(
  name: string,
  brand: Partial<SiteBrand>,
  domain?: string
): SiteBrandFormValues {
  return {
    name,
    ...(domain !== undefined ? { domain } : {}),
    brand: {
      ...EMPTY_SITE_BRAND,
      ...brand,
      // A missing axis inherits from the platform. Never fill it with a UI default.
      theme_defaults: brand.theme_defaults
        ? Object.fromEntries(Object.entries(brand.theme_defaults).filter(([, value]) => value))
        : undefined,
    },
  }
}

export const createSiteSchema = z.object({
  name: z.string().trim().min(1, 'Site name is required.').max(80),
  domain: siteDomainSchema,
  admin_username: z.string().trim().min(1).max(20),
  admin_password: z
    .string()
    .min(12, 'Use at least 12 characters for the administrator password.')
    .max(72),
  admin_display_name: z.string().trim().min(1).max(20),
  admin_email: z.union([z.email(), z.literal('')]),
  page_visibility: sitePageVisibilitySchema,
})
