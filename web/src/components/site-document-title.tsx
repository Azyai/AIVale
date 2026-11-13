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
import { useRouterState } from '@tanstack/react-router'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { PRODUCTS } from '@/features/platform-catalog'
import { DEFAULT_SYSTEM_NAME } from '@/lib/constants'
import { useSystemConfigStore } from '@/stores/system-config-store'

const PUBLIC_SITE_TITLE_KEYS: Readonly<Record<string, string>> = {
  '/products/aitoken/about': 'AIToken',
  '/rankings': 'AIToken',
  '/compute-center': 'Compute Center',
  '/dataset-center': 'Dataset Center',
  '/knowledge-base': 'Knowledge Base',
  '/agent-demo': 'Agent workbench demo',
}

function resolveSiteTitleKey(
  pathname: string,
  matchedRouteIds: readonly string[]
): string | null {
  const path = pathname.replace(/\/+$/, '') || '/'
  const routeIds = matchedRouteIds.map((id) => id.replace(/\/+$/, ''))

  if (
    routeIds.some(
      (id) => id === '/_authenticated' || id.startsWith('/_authenticated/')
    )
  ) {
    return 'AIToken'
  }
  if (
    (path === '/pricing' || path.startsWith('/pricing/')) &&
    routeIds.some((id) => id === '/pricing' || id.startsWith('/pricing/'))
  ) {
    return 'AIToken'
  }
  if (
    (path === '/agent-platform' || path.startsWith('/agent-platform/')) &&
    routeIds.includes('/agent-platform')
  ) {
    return 'Agent workbench'
  }
  if (routeIds.includes('/products/$productId')) {
    return (
      PRODUCTS.find((product) => product.overviewHref === path)?.titleKey ??
      null
    )
  }
  return routeIds.includes(path) ? (PUBLIC_SITE_TITLE_KEYS[path] ?? null) : null
}

/** The sole document-title owner; product identity comes from the current route. */
export function SiteDocumentTitle() {
  const { t } = useTranslation()
  const systemName = useSystemConfigStore((state) => state.config.systemName)
  const titleKey = useRouterState({
    select: (state) =>
      resolveSiteTitleKey(
        state.location.pathname,
        state.matches.map((match) => match.routeId)
      ),
  })
  const title = titleKey ? t(titleKey) : systemName || DEFAULT_SYSTEM_NAME

  useEffect(() => {
    document.title = title
    document
      .querySelector<HTMLMetaElement>('meta[name="title"]')
      ?.setAttribute('content', title)
  }, [title])

  return null
}
