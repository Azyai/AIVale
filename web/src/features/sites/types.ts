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
import type { SiteThemeDefaults } from '@/lib/theme-customization'

export interface SiteBrand {
  system_name: string
  logo: string
  favicon: string
  home_title: string
  home_description: string
  footer_text: string
  login_title: string
  login_description: string
  login_media: string
  login_tags: string
  theme_defaults?: SiteThemeDefaults
}

export interface Site {
  id: number
  domain: string
  name: string
  admin_user_id?: number
  status: 'enabled' | 'disabled'
  revision: number
  brand: SiteBrand
  created_at?: number
  updated_at?: number
  can_manage_brand?: boolean
}

export interface CreateSitePayload {
  request_id: string
  domain: string
  name: string
  admin_username: string
  admin_password: string
  admin_display_name: string
  admin_email?: string
  brand: SiteBrand
}

export interface UpdateSitePayload {
  expected_revision: number
  name?: string
  status?: Site['status']
  brand?: SiteBrand
}

export interface SitePage {
  items: Site[]
  total: number
  page: number
  page_size: number
}
