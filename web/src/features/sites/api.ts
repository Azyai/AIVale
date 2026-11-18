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

import { api } from '@/lib/api'
import { requireServerSuccess } from '@/lib/server-error-message'

import { brandImageKinds } from './types'
import type {
  BrandImageFiles,
  BrandImageKind,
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

function brandRequestBody(payload: object, files?: BrandImageFiles) {
  if (!files || !brandImageKinds.some((kind) => files[kind])) return payload
  const body = new FormData()
  body.set('payload', JSON.stringify(payload))
  for (const kind of brandImageKinds) {
    const file = files[kind]
    if (file) body.set(kind, file)
  }
  return body
}

export async function updateSite(
  id: number,
  payload: UpdateSitePayload,
  files?: BrandImageFiles
): Promise<Site> {
  const response = await api.patch(`/api/sites/${id}`, brandRequestBody(payload, files))
  requireServerSuccess(response.data)
  return response.data.data
}

export async function updateCurrentSiteBrand(
  expected_revision: number,
  brand: SiteBrand,
  files?: BrandImageFiles
): Promise<Site> {
  const response = await api.patch('/api/site/self/brand', brandRequestBody({ expected_revision, brand }, files))
  requireServerSuccess(response.data)
  return response.data.data
}

const mainBrandSchema = z.object({ logo: z.string(), revision: z.number().int().nonnegative() })
export type MainSiteBrand = z.infer<typeof mainBrandSchema>

export async function getMainSiteBrand(signal: AbortSignal): Promise<MainSiteBrand> {
  const response = await api.get('/api/site/main/brand', { signal, disableDuplicate: true })
  requireServerSuccess(response.data)
  return mainBrandSchema.parse(response.data.data)
}

export async function updateMainSiteBrand(base: MainSiteBrand, file: File | null): Promise<MainSiteBrand> {
  const payload = { expected_revision: base.revision, logo: file ? base.logo : '' }
  const response = await api.patch('/api/site/main/brand', brandRequestBody(payload, file ? { logo: file } : undefined))
  requireServerSuccess(response.data)
  return mainBrandSchema.parse(response.data.data)
}

export async function getManagedBrandImage(id: number, kind: BrandImageKind, version: string, signal: AbortSignal): Promise<Blob> {
  const response = await api.get<Blob>(`/api/sites/${id}/assets/${kind}/${encodeURIComponent(version)}`, {
    responseType: 'blob', signal, disableDuplicate: true,
  })
  if (!['image/png', 'image/jpeg'].includes(response.data.type)) throw new Error('Invalid image response')
  return response.data
}
