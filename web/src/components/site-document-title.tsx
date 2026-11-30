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

import { showcaseServices } from '@/features/jingxi-showcase/showcase-services'
import { PRODUCTS } from '@/features/platform-catalog'
import { DEFAULT_SYSTEM_NAME } from '@/lib/constants'
import { useSystemConfigStore } from '@/stores/system-config-store'

const PUBLIC_SITE_TITLE_KEYS: Readonly<Record<string, string>> = {
  [showcaseServices.algorithm.href]: showcaseServices.algorithm.title,
  [showcaseServices.compute.href]: showcaseServices.compute.title,
  [showcaseServices.token.href]: showcaseServices.token.title,
  '/products/aitoken/about': 'AIToken',
  '/rankings': 'AIToken',
  '/compute-center': 'Compute Center',
  '/compute-market': 'Compute market',
  '/dataset-center': 'Dataset Center',
  '/products/model-library/catalog': 'Model catalog',
  '/products/model-library/guide': 'Model selection guide',
  '/knowledge-base': 'Knowledge Base',
  '/agent-demo': 'Agent workbench demo',
}
const MODEL_LIBRARY_DETAIL_ROUTE = '/products/model-library/models/$modelId'

function resolveSiteTitleKey(
  pathname: string,
  matchedRouteIds: readonly string[]
): string | null {
  const path = pathname.replace(/\/+$/, '') || '/'
  const routeIds = matchedRouteIds.map((id) => id.replace(/\/+$/, ''))
  if (path === '/resources' || path.startsWith('/resources/')) {
    return 'Resource library'
  }

  if (
    path === '/knowledge' ||
    (path.startsWith('/knowledge/') &&
      routeIds.some((id) => id.startsWith('/knowledge/')))
  ) {
    return 'RAG system'
  }

  if (
    path === '/business' ||
    (path.startsWith('/business/') &&
      routeIds.some((id) => id.startsWith('/business/')))
  ) {
    return 'Business Hall'
  }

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
  if (routeIds.includes(MODEL_LIBRARY_DETAIL_ROUTE)) return 'Model library'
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
  const { systemName, siteId, homeDescription } = useSystemConfigStore(
    (state) => state.config
  )
  const titleKey = useRouterState({
    select: (state) =>
      resolveSiteTitleKey(
        state.location.pathname,
        state.matches.map((match) => match.routeId)
      ),
  })
  const modelName = useRouterState({
    select: (state) =>
      state.matches.find(
        (match) => match.routeId === MODEL_LIBRARY_DETAIL_ROUTE
      )?.loaderData?.model.name,
  })
  const isModelLibraryOverview = useRouterState({
    select: (state) =>
      state.location.pathname.replace(/\/+$/, '') ===
        '/products/model-library' &&
      state.matches.some(
        (match) =>
          match.routeId === '/products/$productId' && match.status === 'success'
      ),
  })
  const modelLibraryDescription = isModelLibraryOverview
    ? t(
        'Find the right capability for real work, from reading a document to preparing a deployment.',
        { ns: 'model-square' }
      )
    : null
  const brandName = systemName || DEFAULT_SYSTEM_NAME
  let title = brandName
  if (titleKey) {
    title = t(titleKey)
    if (modelName) title = `${modelName} · ${title}`
    if (siteId) title = `${title} · ${brandName}`
  }

  useEffect(() => {
    document.title = title
    document
      .querySelector<HTMLMetaElement>('meta[name="title"]')
      ?.setAttribute('content', title)
    if (siteId && homeDescription) {
      document
        .querySelector<HTMLMetaElement>('meta[name="description"]')
        ?.setAttribute('content', homeDescription)
    }
  }, [title, siteId, homeDescription])

  useEffect(() => {
    if (!modelLibraryDescription) return

    const description = document.querySelector<HTMLMetaElement>(
      'meta[name="description"]'
    )
    const previousDescription = description?.content
    if (description) description.content = modelLibraryDescription
    const social = [
      ['og:title', title],
      ['og:description', modelLibraryDescription],
      [
        'og:image',
        new URL(
          '/visuals/model-library-instrument.webp',
          window.location.origin
        ).href,
      ],
      ['og:type', 'website'],
    ].map(([property, content]) => {
      const meta = document.createElement('meta')
      meta.setAttribute('property', property)
      meta.content = content
      document.head.append(meta)
      return meta
    })

    return () => {
      if (description && previousDescription !== undefined) {
        description.content = previousDescription
      }
      social.forEach((meta) => meta.remove())
    }
  }, [modelLibraryDescription, title, homeDescription])

  return null
}
