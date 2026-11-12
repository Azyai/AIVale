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
import { ArrowUpRight, Box, Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { ProductDefinition } from '@/features/platform-catalog'

import {
  MODEL_LIBRARY_SOURCES,
  MODEL_LIBRARY_TASK_LABELS,
  MODEL_LIBRARY_TASKS,
} from './model-library-sources'
import { ProductPortal } from './product-portal'
import { ProductSubnavigation } from './product-subnavigation'

const LIBRARY_SECTIONS = [
  { labelKey: 'Community references', hash: 'model-repositories' },
  { labelKey: 'Deployment services', hash: 'deployment-services' },
]

const ASSET_LIFECYCLE = [
  {
    titleKey: 'Model cards',
    descriptionKey: 'Purpose, limitations, and source license.',
  },
  {
    titleKey: 'Versions and files',
    descriptionKey: 'Pinned revisions and verifiable weight files.',
  },
  {
    titleKey: 'Deployment specifications',
    descriptionKey: 'Runtime, resources, and deployment eligibility.',
  },
  {
    titleKey: 'Inference services',
    descriptionKey: 'Instance health and an authorized inference endpoint.',
  },
]

export function ModelLibraryLanding(props: { product: ProductDefinition }) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [task, setTask] =
    useState<(typeof MODEL_LIBRARY_TASKS)[number]['id']>('all')
  const search = query.trim().toLowerCase()
  const sources = MODEL_LIBRARY_SOURCES.filter(
    (source) =>
      (task === 'all' || source.task === task) &&
      `${source.owner}/${source.name}`.toLowerCase().includes(search)
  )

  return (
    <ProductPortal fullBleed>
      <ProductSubnavigation
        product={props.product}
        sections={LIBRARY_SECTIONS}
      />
      <header className='border-primary/15 relative overflow-hidden border-b px-5 py-14 sm:px-8 sm:py-20 lg:px-12 2xl:px-16'>
        <h1 className='text-4xl leading-tight font-semibold tracking-tight sm:text-5xl'>
          {t('Model library')}
        </h1>
        <p className='mt-5 max-w-3xl text-2xl leading-snug text-cyan-800 sm:text-3xl dark:text-cyan-200'>
          {t('Discover models. Prepare for deployment.')}
        </p>
        <p className='text-muted-foreground mt-5 max-w-3xl text-base leading-relaxed sm:text-lg'>
          {t(
            'A home for model cards, weight files, versions, and deployment services. AIToken keeps its own catalog of models available through the API.'
          )}
        </p>
        <p className='text-foreground/80 mt-7 flex items-center gap-3 text-sm'>
          <Badge variant='outline'>{t('Planned')}</Badge>
          {t('Model hosting and deployment are under development.')}
        </p>
      </header>

      <section
        id='model-repositories'
        aria-labelledby='model-repositories-heading'
        className='scroll-mt-36 px-5 py-12 sm:px-8 lg:px-12 2xl:px-16'
      >
        <div className='mb-8 flex flex-wrap items-end justify-between gap-5'>
          <div className='max-w-3xl'>
            <h2
              id='model-repositories-heading'
              className='text-2xl font-semibold tracking-tight sm:text-3xl'
            >
              {t('Community references')}
            </h2>
            <p className='text-muted-foreground mt-3 leading-relaxed'>
              {t(
                'These links open external ModelScope repositories. They are not hosted, imported, or deployed on this platform. Files, licenses, and requirements must be checked at the source.'
              )}
            </p>
          </div>
          <p role='status' className='text-muted-foreground text-sm'>
            {t('Showing {{count}} references', { count: sources.length })}
          </p>
        </div>
        <div className='grid items-start gap-8 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-12'>
          <aside aria-label={t('Model tasks')} className='min-w-0'>
            <h3 className='mb-3 font-semibold'>{t('Model tasks')}</h3>
            <div className='flex flex-wrap gap-2 lg:flex-col'>
              {MODEL_LIBRARY_TASKS.map((item) => (
                <Button
                  key={item.id}
                  variant={task === item.id ? 'secondary' : 'ghost'}
                  aria-pressed={task === item.id}
                  onClick={() => setTask(item.id)}
                  className='h-auto min-h-11 justify-start px-4 py-3 whitespace-normal'
                >
                  {t(item.titleKey)}
                </Button>
              ))}
            </div>
          </aside>
          <div className='min-w-0'>
            <Label htmlFor='model-library-search' className='mb-2 block'>
              {t('Search community models')}
            </Label>
            <div className='relative'>
              <Search
                aria-hidden='true'
                className='text-muted-foreground pointer-events-none absolute top-3.5 left-4 size-5'
              />
              <Input
                id='model-library-search'
                type='search'
                value={query}
                maxLength={256}
                onChange={(event) => setQuery(event.target.value)}
                className='h-12 pl-12 text-base'
                placeholder={t('Search by model or publisher')}
              />
            </div>
            {sources.length ? (
              <ul
                aria-label={t('Community model repositories')}
                className='mt-6 grid gap-4 xl:grid-cols-2'
              >
                {sources.map((source) => (
                  <li
                    key={`${source.owner}/${source.name}`}
                    className='min-w-0'
                  >
                    <a
                      href={`https://www.modelscope.cn/models/${source.owner}/${source.name}`}
                      target='_blank'
                      rel='noopener noreferrer'
                      className='border-primary/20 bg-card/70 hover:border-primary/50 focus-visible:ring-ring flex h-full min-w-0 flex-col rounded-xl border p-6 transition-colors focus-visible:ring-2 focus-visible:outline-none'
                    >
                      <div className='text-muted-foreground mb-6 flex items-center justify-between gap-3 text-sm'>
                        <span className='flex min-w-0 items-center gap-2'>
                          <Box
                            aria-hidden='true'
                            className='text-primary size-5 shrink-0'
                          />
                          {source.owner}
                        </span>
                        <ArrowUpRight
                          aria-hidden='true'
                          className='size-4 shrink-0'
                        />
                      </div>
                      <h3 className='text-lg leading-snug font-semibold wrap-anywhere'>
                        {source.name}
                      </h3>
                      <p className='text-muted-foreground mt-3 text-sm'>
                        {t(MODEL_LIBRARY_TASK_LABELS[source.task])}
                      </p>
                      <span className='text-primary mt-7 text-sm font-medium'>
                        {t('View source repository')}
                        <span className='sr-only'>
                          {' '}
                          — {t('Opens in a new tab')}
                        </span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                title={t('No matching community models')}
                description={t(
                  'Try another model name or reset the task filter.'
                )}
                action={
                  <Button
                    variant='outline'
                    onClick={() => {
                      setQuery('')
                      setTask('all')
                    }}
                  >
                    {t('Reset filters')}
                  </Button>
                }
              />
            )}
          </div>
        </div>
      </section>

      <section
        id='deployment-services'
        aria-labelledby='deployment-services-heading'
        className='border-primary/15 scroll-mt-36 border-t px-5 py-12 sm:px-8 sm:py-16 lg:px-12 2xl:px-16'
      >
        <h2
          id='deployment-services-heading'
          className='text-2xl font-semibold tracking-tight sm:text-3xl'
        >
          {t('From a model asset to an inference service')}
        </h2>
        <p className='text-muted-foreground mt-4 max-w-3xl leading-relaxed'>
          {t(
            'Platform deployment is not available yet. The planned workflow will verify model provenance and license, pin files and runtime requirements, and track authorized deployment instances before exposing an inference endpoint.'
          )}
        </p>
        <dl className='border-primary/15 mt-9 grid border-t md:grid-cols-2 xl:grid-cols-4'>
          {ASSET_LIFECYCLE.map((item) => (
            <div key={item.titleKey} className='py-6 pr-6'>
              <dt className='font-semibold'>{t(item.titleKey)}</dt>
              <dd className='text-muted-foreground mt-3 max-w-sm text-sm leading-relaxed'>
                {t(item.descriptionKey)}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </ProductPortal>
  )
}
