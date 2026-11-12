/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { Link, useLocation } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import {
  usePlatformCatalog,
  type ProductDefinition,
} from '@/features/platform-catalog'

type ProductSectionLink = {
  readonly labelKey: string
  readonly hash: string
}

const AITOKEN_SECTIONS: readonly ProductSectionLink[] = [
  { labelKey: 'Plans', hash: 'plans' },
  { labelKey: 'Guide', hash: 'api-access' },
]

const PRODUCT_SECTIONS: readonly ProductSectionLink[] = [
  { labelKey: 'Capabilities', hash: 'product-scope-heading' },
  { labelKey: 'Getting started', hash: 'product-path-heading' },
]

const sectionLinkClassName =
  'text-muted-foreground hover:text-primary aria-current:text-primary focus-visible:ring-ring inline-flex min-h-11 shrink-0 items-center border-b-2 border-transparent px-3 py-2 text-sm font-medium whitespace-nowrap aria-current:border-primary focus-visible:rounded-sm focus-visible:ring-2 focus-visible:outline-none'

export function ProductSubnavigation(props: {
  product: ProductDefinition
  activeSection?: 'overview' | 'api-models'
  sections?: readonly ProductSectionLink[]
}) {
  const { t } = useTranslation()
  const location = useLocation()
  const { apiModelsLink } = usePlatformCatalog()
  const hash = location.hash.replace(/^#/, '')
  const sections =
    props.sections ??
    (props.product.id === 'aitoken' ? AITOKEN_SECTIONS : PRODUCT_SECTIONS)
  const isOverview = props.activeSection !== 'api-models' && !hash

  return (
    <nav
      aria-label={t('{{product}} product navigation', {
        product: t(props.product.titleKey),
      })}
      className='border-primary/15 bg-background/95 sticky top-16 z-30 mt-16 flex min-h-14 w-full items-center gap-4 border-b px-[5%] backdrop-blur-xl sm:gap-8'
    >
      <span className='text-foreground max-w-36 shrink-0 truncate text-base font-semibold sm:max-w-none'>
        {t(props.product.titleKey)}
      </span>
      <div className='flex min-w-0 flex-1 items-stretch gap-1 overflow-x-auto overscroll-x-contain py-1'>
        <Link
          to='/products/$productId'
          params={{ productId: props.product.id }}
          activeOptions={{ exact: true, includeHash: true }}
          aria-current={isOverview ? 'page' : undefined}
          className={sectionLinkClassName}
        >
          {t('Overview')}
        </Link>
        {props.product.id === 'aitoken' && apiModelsLink && (
          <Link
            to={apiModelsLink.href}
            aria-current={
              props.activeSection === 'api-models' ? 'page' : undefined
            }
            className={sectionLinkClassName}
          >
            {t(apiModelsLink.titleKey)}
          </Link>
        )}
        {sections.map((section) => (
          <Link
            key={section.hash}
            to='/products/$productId'
            params={{ productId: props.product.id }}
            hash={section.hash}
            activeOptions={{ exact: true, includeHash: true }}
            aria-current={hash === section.hash ? 'location' : undefined}
            className={sectionLinkClassName}
          >
            {t(section.labelKey)}
          </Link>
        ))}
      </div>
    </nav>
  )
}
