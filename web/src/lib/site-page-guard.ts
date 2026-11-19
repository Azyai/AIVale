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
import type { QueryClient } from '@tanstack/react-query'
import { notFound } from '@tanstack/react-router'

import {
  getSitePageVisibilityForGuard,
  isSitePageVisible,
} from '@/lib/nav-modules'

/**
 * Managed-site page guard for router `beforeLoad` hooks.
 *
 * Throws `notFound()` when the current site hides the page, so a hidden page
 * is a 404 even when its URL is entered directly. Fails open when the status
 * request cannot be resolved; the backend still authorizes requests.
 */
export async function requireVisibleSitePage(
  queryClient: QueryClient,
  page: string
): Promise<void> {
  const visibility = await getSitePageVisibilityForGuard(queryClient)
  if (!isSitePageVisible(visibility, page)) throw notFound()
}
