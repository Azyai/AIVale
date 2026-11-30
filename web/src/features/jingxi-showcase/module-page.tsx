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
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowDown, ArrowLeft, ArrowUpRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'

import { showcaseCatalogOptions } from './module-api'
import { useModuleCopy } from './module-copy'
import { ShowcaseLayout } from './showcase-layout'
import { showcaseServices, type ShowcaseModule } from './showcase-services'

import './module-page.css'

const moduleArtwork = {
  algorithm: '/visuals/model-library-optics.webp',
  compute: '/visuals/compute-market-instrument.webp',
  token: '/visuals/model-library-instrument.webp',
} satisfies Record<ShowcaseModule, string>

export function ShowcaseModulePage(props: { module: ShowcaseModule }) {
  const { t } = useTranslation()
  const service = showcaseServices[props.module]
  const copy = useModuleCopy(props.module)

  return (
    <ShowcaseLayout active={props.module}>
      <div className='showcase-module' data-module={props.module}>
        <header className='showcase-module-hero'>
          <img
            alt=''
            aria-hidden='true'
            className='showcase-module-artwork'
            fetchPriority='high'
            src={moduleArtwork[props.module]}
            width={1536}
            height={1024}
          />
          <div className='showcase-module-inner showcase-module-intro'>
            <Link to='/' className='showcase-module-back'>
              <ArrowLeft size={16} aria-hidden='true' />
              {t('Back to homepage')}
            </Link>
            <h1>{t(service.title)}</h1>
            <p className='showcase-module-subtitle'>{t(service.subtitle)}</p>
            <p className='showcase-module-description'>{copy.description}</p>
            <a
              href='#showcase-catalog-heading'
              className={buttonVariants({
                size: 'lg',
                className: 'showcase-module-catalog-link',
              })}
            >
              {t('View resource catalog')}
              <ArrowDown size={16} aria-hidden='true' />
            </a>
          </div>
        </header>
        <section
          aria-label={t('Service scope')}
          className='showcase-module-scope'
        >
          <dl className='showcase-module-inner'>
            {copy.scope.map((item) => (
              <div key={item.title}>
                <dt>{item.title}</dt>
                <dd>{item.description}</dd>
              </div>
            ))}
          </dl>
        </section>
        <ModuleCatalog module={props.module} title={copy.catalogTitle} />
        <nav
          aria-label={t('Related platform tools')}
          className='showcase-module-tools'
        >
          <div className='showcase-module-inner'>
            <h2>{t('Related platform tools')}</h2>
            <ul role='list'>
              {copy.related.map((item) => (
                <li key={item.label}>
                  <Link
                    {...item.link}
                    className={buttonVariants({
                      variant: 'outline',
                      className: 'showcase-module-tool-link',
                    })}
                  >
                    {item.label}
                    <ArrowUpRight size={16} aria-hidden='true' />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </nav>
      </div>
    </ShowcaseLayout>
  )
}

function ModuleCatalog(props: { module: ShowcaseModule; title: string }) {
  const { t } = useTranslation()
  const catalog = useQuery(showcaseCatalogOptions(props.module))

  return (
    <section
      aria-labelledby='showcase-catalog-heading'
      className='showcase-module-inner showcase-module-catalog'
    >
      <h2 id='showcase-catalog-heading' tabIndex={-1}>
        {props.title}
      </h2>

      {catalog.isPending && (
        <div role='status' className='showcase-module-catalog-state'>
          <LoadingState />
        </div>
      )}
      {catalog.isError && (
        <div className='showcase-module-catalog-state'>
          <ErrorState
            title={t('Unable to load resources')}
            onRetry={() => void catalog.refetch()}
          />
        </div>
      )}
      {catalog.isSuccess && catalog.data.length === 0 && (
        <div className='showcase-module-catalog-state'>
          <EmptyState title={t('No resources available')} />
        </div>
      )}
      {catalog.isSuccess && catalog.data.length > 0 && (
        <div className='showcase-module-directory'>
          <div className='showcase-module-record-head' aria-hidden='true'>
            <span>{t('Category')}</span>
            <span>{t('Name')}</span>
            <span>{t('Details')}</span>
            <span>{t('Status')}</span>
          </div>
          <ul role='list' className='showcase-module-records'>
            {catalog.data.map((item) => (
              <li key={item.id} className='showcase-module-record'>
                <p className='showcase-module-record-category'>
                  {item.category}
                </p>
                <div className='showcase-module-record-summary'>
                  <h3>{item.title}</h3>
                  <p>{item.description}</p>
                </div>
                {item.details.length > 0 && (
                  <ul role='list' className='showcase-module-record-details'>
                    {item.details.map((detail) => (
                      <li key={detail}>{detail}</li>
                    ))}
                  </ul>
                )}
                <Badge
                  variant='secondary'
                  className='showcase-module-record-status'
                >
                  {item.status}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
