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
import { ArrowDown, ArrowRight, ArrowUpRight, Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { ProductDefinition } from '@/features/platform-catalog'
import { useSystemConfig } from '@/hooks/use-system-config'
import { cn } from '@/lib/utils'

import {
  MODEL_LIBRARY_CAPABILITIES,
  MODEL_LIBRARY_SOURCES,
  MODEL_LIBRARY_TASK_LABELS,
  MODEL_LIBRARY_TASKS,
} from './model-library-sources'
import { ProductPortal } from './product-portal'

export function ModelLibraryLanding(props: { product: ProductDefinition }) {
  const { t } = useTranslation()
  const { systemName } = useSystemConfig()
  const [query, setQuery] = useState('')
  const [task, setTask] =
    useState<(typeof MODEL_LIBRARY_TASKS)[number]['id']>('all')
  const search = query.trim().toLowerCase()
  const capabilities = MODEL_LIBRARY_CAPABILITIES.filter((item) => {
    const category = MODEL_LIBRARY_TASKS.find((entry) => entry.id === item.task)
    return (
      (task === 'all' || item.task === task) &&
      `${item.titleKey} ${t(item.titleKey)} ${category ? t(category.titleKey) : ''}`
        .toLowerCase()
        .includes(search)
    )
  })

  return (
    <ProductPortal product={props.product} fullBleed>
      <header className='border-primary/15 relative overflow-hidden border-b px-5 pt-28 pb-14 sm:px-8 sm:pb-20 md:pt-40 lg:px-12 2xl:px-16'>
        <div className='grid max-w-7xl gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,0.42fr)] lg:items-end'>
          <div>
            <h1 className='text-4xl leading-tight font-semibold tracking-tight sm:text-5xl'>
              {t('{{name}} model library', { name: systemName })}
            </h1>
            <p className='mt-5 max-w-3xl text-2xl leading-snug text-cyan-800 sm:text-3xl dark:text-cyan-200'>
              {t('Explore models for real-world work.')}
            </p>
            <p className='text-muted-foreground mt-5 max-w-2xl text-base leading-relaxed sm:text-lg'>
              {t(
                'Explore application directions across documents, visual inspection, industry and urban governance, alongside self-developed and external models.'
              )}
            </p>
            <a
              href='#model-repositories'
              className={cn(buttonVariants({ size: 'lg' }), 'mt-8 gap-2')}
            >
              {t('Explore capability directions')}
              <ArrowDown aria-hidden='true' className='size-4' />
            </a>
          </div>
          <div className='border-primary/20 border-t pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8'>
            <p className='text-foreground text-sm font-semibold'>
              {t('Built around practical scenarios')}
            </p>
            <p className='text-muted-foreground mt-3 text-sm leading-relaxed'>
              {t(
                'Browse capability directions and public model sources. Contact us offline to discuss model selection and application needs.'
              )}
            </p>
          </div>
        </div>
      </header>

      <section
        id='model-repositories'
        aria-labelledby='model-repositories-heading'
        className='px-5 py-12 sm:px-8 sm:py-16 lg:px-12 2xl:px-16'
      >
        <div className='mb-8 flex flex-wrap items-end justify-between gap-5'>
          <div className='max-w-3xl'>
            <h2
              id='model-repositories-heading'
              className='text-2xl font-semibold tracking-tight sm:text-3xl'
            >
              {t('Capability directions')}
            </h2>
            <p className='text-muted-foreground mt-3 leading-relaxed'>
              {t(
                'Find a direction by scenario or keyword, from invoice recognition to industrial and urban inspection.'
              )}
            </p>
          </div>
          <p role='status' className='text-muted-foreground text-sm'>
            {t('Showing {{count}} directions', { count: capabilities.length })}
          </p>
        </div>
        <div className='grid items-start gap-8 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-12'>
          <aside aria-label={t('Capability categories')} className='min-w-0'>
            <h3 className='mb-3 font-semibold'>{t('Capability categories')}</h3>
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
              {t('Search capability directions')}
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
                placeholder={t('Search by capability or scenario')}
              />
            </div>
            {capabilities.length ? (
              <ul
                aria-label={t('Capability directions')}
                className='border-primary/15 mt-6 grid border-t sm:grid-cols-2'
              >
                {capabilities.map((item) => {
                  const category = MODEL_LIBRARY_TASKS.find(
                    (entry) => entry.id === item.task
                  )
                  return (
                    <li
                      key={item.titleKey}
                      className='border-primary/15 border-b'
                    >
                      <Dialog>
                        <DialogTrigger
                          render={
                            <Button
                              type='button'
                              variant='ghost'
                              className='group hover:bg-muted/50 focus-visible:ring-ring flex h-auto min-h-24 w-full items-center justify-between gap-3 rounded-sm px-2 py-5 text-left whitespace-normal transition-colors focus-visible:ring-2 focus-visible:outline-none'
                            />
                          }
                        >
                          <span className='min-w-0'>
                            <span className='block font-medium'>
                              {t(item.titleKey)}
                            </span>
                            <span className='text-muted-foreground group-hover:text-primary mt-2 flex items-center gap-1 text-sm'>
                              {t('View details')}
                              <ArrowRight
                                aria-hidden='true'
                                className='size-4'
                              />
                            </span>
                          </span>
                          {category && (
                            <Badge variant='outline' className='shrink-0'>
                              {t(category.titleKey)}
                            </Badge>
                          )}
                        </DialogTrigger>
                        <DialogContent className='sm:max-w-lg'>
                          <DialogHeader className='pr-8'>
                            {category && (
                              <Badge variant='outline' className='mb-2 w-fit'>
                                {t(category.titleKey)}
                              </Badge>
                            )}
                            <DialogTitle className='text-xl leading-snug font-semibold'>
                              {t(item.titleKey)}
                            </DialogTitle>
                            <DialogDescription className='pt-2 text-base leading-relaxed'>
                              {t(item.descriptionKey)}
                            </DialogDescription>
                          </DialogHeader>
                        </DialogContent>
                      </Dialog>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <EmptyState
                title={t('No matching directions')}
                description={t(
                  'Try another keyword or reset the category filter.'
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
        aria-labelledby='model-sources-heading'
        className='border-primary/15 border-t px-5 py-12 sm:px-8 sm:py-16 lg:px-12 2xl:px-16'
      >
        <div className='grid gap-8 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:gap-16'>
          <div>
            <h2
              id='model-sources-heading'
              className='text-2xl font-semibold tracking-tight sm:text-3xl'
            >
              {t('External model sources')}
            </h2>
            <p className='text-muted-foreground mt-4 max-w-xl leading-relaxed'>
              {t(
                'These public repositories open on ModelScope. Check the source for model details, licenses and usage requirements.'
              )}
            </p>
          </div>
          <ul className='border-primary/15 border-t'>
            {MODEL_LIBRARY_SOURCES.map((source) => (
              <li
                key={`${source.owner}/${source.name}`}
                className='border-primary/15 border-b'
              >
                <a
                  href={`https://www.modelscope.cn/models/${source.owner}/${source.name}`}
                  target='_blank'
                  rel='noopener noreferrer'
                  className='group focus-visible:ring-ring flex min-h-20 items-center justify-between gap-4 rounded-sm py-4 focus-visible:ring-2 focus-visible:outline-none'
                >
                  <span className='min-w-0'>
                    <span className='block font-semibold wrap-anywhere'>
                      {source.name}
                    </span>
                    <span className='text-muted-foreground mt-1 block text-sm'>
                      {source.owner} ·{' '}
                      {t(MODEL_LIBRARY_TASK_LABELS[source.task])}
                    </span>
                  </span>
                  <ArrowUpRight
                    aria-hidden='true'
                    className='text-muted-foreground group-hover:text-primary size-5 shrink-0'
                  />
                  <span className='sr-only'>{t('Opens in a new tab')}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </ProductPortal>
  )
}
