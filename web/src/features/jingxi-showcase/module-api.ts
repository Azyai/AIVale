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
import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { notFound } from '@tanstack/react-router'
import { z } from 'zod'

import { api } from '@/lib/api'
import { statusQueryOptions } from '@/lib/status-query'

import type { ShowcaseModule } from './showcase-services'

const catalogResponse = z.object({
  success: z.literal(true),
  data: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      category: z.string(),
      description: z.string(),
      details: z.array(z.string()),
      status: z.string(),
    })
  ),
})

export function showcaseCatalogOptions(module: ShowcaseModule) {
  return queryOptions({
    queryKey: ['jingxi-demo', 'catalog', module],
    queryFn: async ({ signal }) => {
      const response = await api.get(`/api/jingxi-demo/catalog/${module}`, {
        signal,
        disableDuplicate: true,
        skipErrorHandler: true,
      })
      return catalogResponse.parse(response.data).data
    },
    staleTime: 60_000,
    retry: false,
  })
}

export async function requireJingxiShowcase(queryClient: QueryClient) {
  const status = await queryClient.fetchQuery(statusQueryOptions)
  if (status?.jingxi_demo !== true) throw notFound()
}
