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
import { queryOptions, useQuery } from '@tanstack/react-query'

import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { getCurrentSite } from './api'

export function canManageSites(role: number | undefined, siteId: number) {
  return role === ROLE.SUPER_ADMIN && siteId === 0
}

export function currentSiteQueryOptions(
  siteId: number,
  userId: number | undefined
) {
  return queryOptions({
    queryKey: ['current-site', siteId, userId],
    queryFn: getCurrentSite,
    staleTime: 30_000,
    enabled: siteId > 0 && Boolean(userId),
  })
}

export function useSiteAccess() {
  const user = useAuthStore((state) => state.auth.user)
  const siteId = useSystemConfigStore((state) => state.config.siteId ?? 0)
  const query = useQuery({
    ...currentSiteQueryOptions(siteId, user?.id),
    enabled: siteId > 0 && user?.role === ROLE.ADMIN,
  })
  return {
    siteId,
    canManageSites: canManageSites(user?.role, siteId),
    canManageBrand:
      user?.role === ROLE.ADMIN &&
      siteId > 0 &&
      query.data?.id === siteId &&
      query.data.can_manage_brand === true,
    query,
  }
}
