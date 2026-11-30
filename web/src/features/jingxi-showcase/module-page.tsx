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
import { ArrowLeft, ArrowUpRight, Database } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Badge } from '@/components/ui/badge'

import { showcaseCatalogOptions } from './module-api'
import { useModuleCopy } from './module-copy'
import { ShowcaseLayout } from './showcase-layout'
import { showcaseServices, type ShowcaseModule } from './showcase-services'

import './module-page.css'

export function ShowcaseModulePage(props: { module: ShowcaseModule }) {
  const { t } = useTranslation()
  const service = showcaseServices[props.module]
  const copy = useModuleCopy(props.module)
  const Icon = service.icon

  return (
    <ShowcaseLayout active={props.module}>
      <div className='showcase-module' data-module={props.module}>
        <header className='showcase-module-hero'>
          <div className='showcase-container'>
            <Link to='/' className='showcase-module-back'>
              <ArrowLeft size={16} aria-hidden='true' />
              {t('Back to homepage')}
            </Link>
            <div className='showcase-module-hero-grid'>
              <div>
                <p className='showcase-module-subtitle'>
                  <Icon size={22} aria-hidden='true' />
                  {t(service.subtitle)}
                </p>
                <h1>{t(service.title)}</h1>
                <p className='showcase-module-description'>
                  {copy.description}
                </p>
              </div>
              <dl
                aria-label={t('Service scope')}
                className='showcase-module-scope'
              >
                {copy.scope.map((item) => (
                  <div key={item.title}>
                    <dt>{item.title}</dt>
                    <dd>{item.description}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </header>
        <ModuleCatalog module={props.module} title={copy.catalogTitle} />
        <nav
          aria-label={t('Related platform tools')}
          className='showcase-container showcase-module-tools'
        >
          <h2>{t('Related platform tools')}</h2>
          <ul role='list'>
            {copy.related.map((item) => (
              <li key={item.label}>
                <Link {...item.link} className='showcase-module-tool-link'>
                  {item.label}
                  <ArrowUpRight size={16} aria-hidden='true' />
                </Link>
              </li>
            ))}
          </ul>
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
      className='showcase-container showcase-module-catalog'
    >
      <div className='showcase-module-catalog-heading'>
        <h2 id='showcase-catalog-heading'>{props.title}</h2>
        <Badge variant='outline' className='showcase-module-sample'>
          <Database size={14} aria-hidden='true' />
          {t('Simulated data')}
        </Badge>
      </div>
      <p className='showcase-module-catalog-note'>
        {t('Entries are examples from the local demonstration database.')}
      </p>

      {catalog.isPending && (
        <div role='status' className='showcase-module-catalog-state'>
          <LoadingState message={t('Loading demonstration catalog…')} />
        </div>
      )}
      {catalog.isError && (
        <div className='showcase-module-catalog-state'>
          <ErrorState
            title={t('Unable to load demonstration catalog')}
            description={t(
              'Check that the local demonstration service is running.'
            )}
            onRetry={() => void catalog.refetch()}
          />
        </div>
      )}
      {catalog.isSuccess && catalog.data.length === 0 && (
        <div className='showcase-module-catalog-state'>
          <EmptyState
            title={t('No demonstration entries yet')}
            description={t(
              'The local database does not contain sample entries for this service.'
            )}
          />
        </div>
      )}
      {catalog.isSuccess && catalog.data.length > 0 && (
        <ul role='list' className='showcase-module-records'>
          {catalog.data.map((item) => (
            <li key={item.id}>
              <article className='showcase-module-record'>
                <div className='showcase-module-record-labels'>
                  <p>{item.category}</p>
                  <Badge
                    variant='outline'
                    className='showcase-module-record-status'
                  >
                    {item.status}
                  </Badge>
                </div>
                <h3>{item.title}</h3>
                <p>{item.description}</p>
                {item.details.length > 0 && (
                  <ul role='list'>
                    {item.details.map((detail) => (
                      <li key={detail}>{detail}</li>
                    ))}
                  </ul>
                )}
              </article>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
