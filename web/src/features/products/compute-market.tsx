import { Link } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, Cpu, Layers3 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PRODUCTS } from '@/features/platform-catalog'

import { ProductPortal } from './product-portal'

type Category = 'all' | '910b' | '910c' | '950' | 'nvidia'
type Resource = {
  id: string
  model: string
  count: string
  category: Exclude<Category, 'all'>
  useKey: string
}

const RESOURCES: Resource[] = [
  {
    id: 'b1',
    model: 'Huawei Ascend 910B',
    count: '1',
    category: '910b',
    useKey: 'Development and experimentation',
  },
  {
    id: 'b2',
    model: 'Huawei Ascend 910B',
    count: '2',
    category: '910b',
    useKey: 'Model fine-tuning',
  },
  {
    id: 'b3',
    model: 'Huawei Ascend 910B',
    count: '4',
    category: '910b',
    useKey: 'Model training',
  },
  {
    id: 'b4',
    model: 'Huawei Ascend 910B',
    count: '8',
    category: '910b',
    useKey: 'Distributed training',
  },
  {
    id: 'b5',
    model: 'Huawei Ascend 910B',
    count: '16',
    category: '910b',
    useKey: 'Large-scale workloads',
  },
  {
    id: 'c1',
    model: 'Huawei Ascend 910C',
    count: '1',
    category: '910c',
    useKey: 'Development and experimentation',
  },
  {
    id: 'c2',
    model: 'Huawei Ascend 910C',
    count: '4',
    category: '910c',
    useKey: 'Model fine-tuning',
  },
  {
    id: 'c3',
    model: 'Huawei Ascend 910C',
    count: '8',
    category: '910c',
    useKey: 'Distributed training',
  },
  {
    id: 'c4',
    model: 'Huawei Ascend 910C',
    count: '16',
    category: '910c',
    useKey: 'Large-scale workloads',
  },
  {
    id: 'a1',
    model: 'Huawei Ascend 950',
    count: '1',
    category: '950',
    useKey: 'Development and experimentation',
  },
  {
    id: 'a2',
    model: 'Huawei Ascend 950',
    count: '4',
    category: '950',
    useKey: 'Model training',
  },
  {
    id: 'a3',
    model: 'Huawei Ascend 950',
    count: '8',
    category: '950',
    useKey: 'Distributed training',
  },
  {
    id: 'n1',
    model: 'NVIDIA RTX 3090',
    count: '1',
    category: 'nvidia',
    useKey: 'Development and experimentation',
  },
  {
    id: 'n2',
    model: 'NVIDIA RTX 5060',
    count: '1',
    category: 'nvidia',
    useKey: 'Development and experimentation',
  },
  {
    id: 'n3',
    model: 'NVIDIA A6000',
    count: '1',
    category: 'nvidia',
    useKey: 'Model fine-tuning',
  },
  {
    id: 'n4',
    model: 'NVIDIA A6000 Pro',
    count: '1',
    category: 'nvidia',
    useKey: 'Model training',
  },
]

export function ComputeMarket() {
  const { t } = useTranslation()
  const [category, setCategory] = useState<Category>('all')
  const compute = PRODUCTS.find((product) => product.id === 'compute')
  const resources = RESOURCES.filter(
    (resource) => category === 'all' || resource.category === category
  )
  const filters: { value: Category; label: string }[] = [
    { value: 'all', label: t('All resources') },
    { value: '910b', label: t('Huawei Ascend 910B') },
    { value: '910c', label: t('Huawei Ascend 910C') },
    { value: '950', label: t('Huawei Ascend 950') },
    { value: 'nvidia', label: 'NVIDIA' },
  ]

  return (
    <ProductPortal product={compute} fullBleed noWash>
      <header className='bg-slate-950 px-5 pt-28 pb-12 text-white sm:px-8 sm:pt-36 sm:pb-16 lg:px-12'>
        <div className='mx-auto max-w-7xl'>
          <Link
            to='/products/$productId'
            params={{ productId: 'compute' }}
            className='inline-flex items-center gap-2 text-sm text-cyan-200 hover:text-white'
          >
            <ArrowLeft aria-hidden='true' className='size-4' />{' '}
            {t('Back to compute platform')}
          </Link>
          <div className='mt-8 grid gap-8 md:grid-cols-[1fr_auto] md:items-end'>
            <div className='max-w-2xl'>
              <p className='text-xs font-semibold tracking-[0.18em] text-cyan-300 uppercase'>
                COMPUTE MARKET
              </p>
              <h1 className='mt-3 text-4xl font-semibold tracking-tight sm:text-5xl'>
                {t('Compute market')}
              </h1>
              <p className='mt-5 leading-relaxed text-slate-300'>
                {t(
                  'Explore sample accelerator configurations for AI training, inference, and development.'
                )}
              </p>
            </div>
            <div className='rounded-2xl border border-cyan-300/20 bg-white/5 px-6 py-5'>
              <p className='text-3xl font-semibold text-cyan-200'>1000+ P</p>
              <p className='mt-1 text-sm text-slate-300'>
                {t('Platform compute scale')}
              </p>
            </div>
          </div>
        </div>
      </header>
      <section
        className='mx-auto max-w-7xl px-5 py-12 sm:px-8 lg:px-12'
        aria-labelledby='market-list-heading'
      >
        <div className='flex flex-wrap items-end justify-between gap-5'>
          <div>
            <h2 id='market-list-heading' className='text-2xl font-semibold'>
              {t('Browse resources')}
            </h2>
            <p className='text-muted-foreground mt-2 text-sm'>
              {t(
                'Individuals and businesses can consult offline. Online rental will be supported in the future.'
              )}
            </p>
          </div>
        </div>
        <div
          className='mt-6 flex flex-wrap gap-2'
          role='group'
          aria-label={t('Filter by accelerator')}
        >
          {filters.map((filter) => (
            <Button
              key={filter.value}
              variant={category === filter.value ? 'default' : 'outline'}
              aria-pressed={category === filter.value}
              onClick={() => setCategory(filter.value)}
            >
              {filter.label}
            </Button>
          ))}
        </div>
        <div className='mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3'>
          {resources.map((resource) => (
            <article
              key={resource.id}
              className='border-border bg-card flex flex-col rounded-2xl border p-6'
            >
              <div className='flex items-start justify-between gap-3'>
                <span className='bg-primary/10 text-primary flex size-11 items-center justify-center rounded-xl'>
                  <Cpu aria-hidden='true' className='size-5' />
                </span>
                <Badge variant='outline'>{t('Example configuration')}</Badge>
              </div>
              <h3 className='mt-5 text-lg font-semibold'>
                {t(resource.model)}
              </h3>
              <p className='text-muted-foreground mt-1 text-sm'>
                {t(resource.useKey)}
              </p>
              <dl className='border-border mt-5 grid grid-cols-2 gap-4 border-t pt-5 text-sm'>
                <div>
                  <dt className='text-muted-foreground'>{t('Accelerators')}</dt>
                  <dd className='mt-1 font-semibold'>{resource.count}</dd>
                </div>
                <div>
                  <dt className='text-muted-foreground'>{t('Accelerator memory')}</dt>
                  <dd className='mt-1 font-medium'>
                    {t('Confirm on consultation')}
                  </dd>
                </div>
              </dl>
              <p className='mt-5 text-sm font-medium'>
                {t('Consult for pricing and availability')}
              </p>
              <Dialog
                title={t(resource.model)}
                description={t(
                  'Example configuration only; actual availability and pricing are subject to consultation.'
                )}
                trigger={
                  <Button
                    variant='outline'
                    className='mt-5 w-full justify-between'
                    aria-label={`${t('View resource details')} - ${t(resource.model)} × ${resource.count}`}
                  >
                    {t('View resource details')}
                    <ArrowRight aria-hidden='true' className='size-4' />
                  </Button>
                }
              >
                <div className='border-border bg-muted/30 rounded-xl border p-5'>
                  <div className='flex items-center gap-2 font-semibold'>
                    <Layers3
                      aria-hidden='true'
                      className='text-primary size-5'
                    />
                    {t(resource.model)} × {resource.count}
                  </div>
                  <dl className='mt-5 grid gap-4 text-sm sm:grid-cols-2'>
                    <div>
                      <dt className='text-muted-foreground'>
                        {t('Suggested workload')}
                      </dt>
                      <dd className='mt-1'>{t(resource.useKey)}</dd>
                    </div>
                    <div>
                      <dt className='text-muted-foreground'>
                        {t('Memory and configuration')}
                      </dt>
                      <dd className='mt-1'>{t('Confirm on consultation')}</dd>
                    </div>
                    <div>
                      <dt className='text-muted-foreground'>
                        {t('Rental term')}
                      </dt>
                      <dd className='mt-1'>{t('Discuss offline')}</dd>
                    </div>
                    <div>
                      <dt className='text-muted-foreground'>
                        {t('Pricing and availability')}
                      </dt>
                      <dd className='mt-1'>{t('Discuss offline')}</dd>
                    </div>
                  </dl>
                  <p className='text-muted-foreground mt-5 text-sm leading-relaxed'>
                    {t(
                      'Contact us offline to discuss rental. Individuals and businesses are welcome.'
                    )}
                  </p>
                </div>
              </Dialog>
            </article>
          ))}
        </div>
      </section>
    </ProductPortal>
  )
}
