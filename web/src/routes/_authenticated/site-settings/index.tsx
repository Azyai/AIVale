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
import { createFileRoute, redirect } from '@tanstack/react-router'

import { currentSiteQueryOptions } from '@/features/sites/access'
import { SiteBrandingPage } from '@/features/sites/site-branding-page'
import { ROLE } from '@/lib/roles'
import { statusQueryOptions } from '@/lib/status-query'
import { useAuthStore } from '@/stores/auth-store'

export const Route = createFileRoute('/_authenticated/site-settings/')({
  beforeLoad: async ({ context }) => {
    if (useAuthStore.getState().auth.user?.role !== ROLE.ADMIN) {
      throw redirect({ to: '/403' })
    }
    const status = await context.queryClient.fetchQuery(statusQueryOptions)
    const siteId = Number(status?.site_id ?? 0)
    if (siteId <= 0) throw redirect({ to: '/403' })
    const site = await context.queryClient.fetchQuery(
      currentSiteQueryOptions(siteId, useAuthStore.getState().auth.user?.id)
    )
    if (site.id !== siteId || !site.can_manage_brand) {
      throw redirect({ to: '/403' })
    }
  },
  component: SiteBrandingPage,
})
