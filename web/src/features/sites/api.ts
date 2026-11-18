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
import { api } from '@/lib/api'
import { requireServerSuccess } from '@/lib/server-error-message'

import type {
  CreateSitePayload,
  Site,
  SiteBrand,
  SitePage,
  UpdateSitePayload,
} from './types'

export async function getSites(page: number): Promise<SitePage> {
  const response = await api.get('/api/sites', {
    params: { p: page, page_size: 20 },
  })
  requireServerSuccess(response.data)
  return response.data.data
}

export async function getCurrentSite(): Promise<Site> {
  const response = await api.get('/api/site/self')
  requireServerSuccess(response.data)
  return response.data.data
}

export async function createSite(
  payload: CreateSitePayload,
  proofToken: string
): Promise<Site> {
  const response = await api.post('/api/sites', payload, {
    headers: { 'X-Security-Proof': proofToken },
    singleUseAuthorization: true,
  })
  requireServerSuccess(response.data)
  return response.data.data
}

export async function updateSite(
  id: number,
  payload: UpdateSitePayload
): Promise<Site> {
  const response = await api.patch(`/api/sites/${id}`, payload)
  requireServerSuccess(response.data)
  return response.data.data
}

export async function updateCurrentSiteBrand(
  expected_revision: number,
  brand: SiteBrand
): Promise<Site> {
  const response = await api.patch('/api/site/self/brand', {
    expected_revision,
    brand,
  })
  requireServerSuccess(response.data)
  return response.data.data
}
