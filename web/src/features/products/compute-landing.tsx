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
import {
  ArrowRight,
  Boxes,
  Cpu,
  Layers3,
  Sparkles,
} from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import type { ProductDefinition } from '@/features/platform-catalog'
import { cn } from '@/lib/utils'

import { ProductPortal } from './product-portal'

const GPU_RESOURCES = [
  {
    name: '昇腾 Ascend 910B',
    descriptionKey: 'Single GPU for experimentation',
  },
  {
    name: '昇腾 Ascend 910C',
    descriptionKey: 'Single GPU for development and creative workloads',
  },
  {
    name: 'Ascend 910B × 8',
    descriptionKey: 'High-memory GPU for training',
  },
]

const PRODUCTS = [
  {
    icon: Cpu,
    number: '01',
    titleKey: 'Accelerator computing',
    descriptionKey:
      'Accelerator resources for model training, experimentation, and other compute-intensive work.',
    detailKey: 'For individual projects and development',
    resources: GPU_RESOURCES,
  },
  {
    icon: Layers3,
    number: '02',
    titleKey: 'Accelerator clusters',
    descriptionKey:
      'A computing resource direction for workloads that need multiple GPUs.',
    detailKey: 'For larger workloads and teams',
    resources: [
      {
        name: 'Ascend 910B × 4',
        descriptionKey: '4 GPUs for parallel training',
      },
      {
        name: 'Ascend 910B × 8',
        descriptionKey: '8 GPUs for distributed workloads',
      },
      {
        name: 'Ascend 910C × 8',
        descriptionKey: '8 GPUs for large-scale training',
      },
    ],
  },
  {
    icon: Boxes,
    number: '03',
    titleKey: 'Compute scheduling',
    descriptionKey:
      'Bring computing resources and workload requirements together in one place.',
    detailKey: 'For managing compute needs',
    resources: [
      {
        nameKey: 'Single-GPU workload',
        descriptionKey: 'One GPU allocated to a task',
      },
      {
        nameKey: 'Multi-GPU workload',
        descriptionKey: 'Multiple GPUs allocated to a task',
      },
      {
        nameKey: 'Shared resource pool',
        descriptionKey: 'Resources grouped for workload scheduling',
      },
    ],
  },
]

const SCENARIOS = [
  {
    titleKey: 'Model training',
    descriptionKey:
      'Support experiments, fine-tuning, and iterative model development.',
  },
  {
    titleKey: 'Model inference',
    descriptionKey:
      'Explore GPU resources for running AI models and applications.',
  },
  {
    titleKey: 'Creative production',
    descriptionKey:
      'Meet compute needs for image, video, and other creative workflows.',
  },
  {
    titleKey: 'Research and development',
    descriptionKey:
      'Give research and engineering projects room to experiment.',
  },
]

export function ComputeLanding(props: { product: ProductDefinition }) {
  const { t } = useTranslation()

  return (
    <ProductPortal product={props.product} fullBleed noWash>
      <header className='relative isolate overflow-hidden bg-slate-950 px-5 pt-28 pb-16 text-white sm:px-8 sm:pt-36 sm:pb-20 lg:px-12 2xl:px-16'>
        <div
          aria-hidden='true'
          className='pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_75%_35%,rgba(37,99,235,0.3),transparent_48%)]'
        />
        <div className='mx-auto grid max-w-7xl items-center gap-12 lg:min-h-[30rem] lg:grid-cols-[1.1fr_0.9fr]'>
          <div className='max-w-3xl'>
            <div className='flex flex-wrap items-center gap-3'>
              <span className='text-xs font-semibold tracking-[0.2em] text-cyan-300 uppercase'>
                GPU COMPUTE
              </span>
              <Badge
                variant='outline'
                className='border-cyan-300/40 text-cyan-100'
              >
                {t('Offline rental available')}
              </Badge>
            </div>
            <h1 className='mt-6 text-4xl leading-tight font-semibold tracking-tight sm:text-5xl xl:text-6xl'>
              {t('Compute for what you want to build.')}
            </h1>
            <p className='mt-6 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg'>
              {t(
                'Explore GPU rental and compute scheduling products for AI development, creative work, and research.'
              )}
            </p>
            <p className='mt-4 text-sm leading-relaxed text-slate-400'>
              {t(
                'Contact us offline to discuss configurations, pricing and availability. Individuals and businesses are welcome. Online rental will be supported in the future.'
              )}
            </p>
            <div className='mt-8 flex flex-wrap gap-3'>
              <Link
                to='/compute-market'
                className={cn(
                  buttonVariants({ size: 'lg' }),
                  'h-12 gap-3 bg-cyan-300 px-5 text-slate-950 hover:bg-cyan-200'
                )}
              >
                {t('Explore compute market')}{' '}
                <ArrowRight aria-hidden='true' className='size-4' />
              </Link>
              <a
                href='#product-path-heading'
                className='inline-flex min-h-12 items-center gap-2 rounded-lg px-4 text-sm font-medium text-white transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-cyan-300 focus-visible:outline-none'
              >
                {t('Explore use cases')}{' '}
                <ArrowRight aria-hidden='true' className='size-4' />
              </a>
            </div>
          </div>
          <div
            aria-hidden='true'
            className='relative mx-auto flex aspect-square w-full max-w-md items-center justify-center'
          >
            <div className='absolute inset-[8%] rotate-45 rounded-[3rem] border border-cyan-300/15' />
            <div className='absolute inset-[18%] rotate-45 rounded-[2.5rem] border border-cyan-300/25 bg-blue-500/5' />
            <div className='relative flex size-40 items-center justify-center rounded-3xl border border-cyan-200/50 bg-slate-900 shadow-[0_0_100px_rgba(34,211,238,0.25)] sm:size-48'>
              <div className='absolute inset-3 rounded-2xl border border-cyan-300/20' />
              <Cpu
                className='size-20 text-cyan-300 sm:size-24'
                strokeWidth={1}
              />
            </div>
            <span className='absolute top-[15%] right-[8%] rounded-full border border-cyan-300/30 bg-slate-900 px-3 py-1 text-xs tracking-widest text-cyan-200'>
              GPU
            </span>
            <span className='absolute bottom-[17%] left-[5%] rounded-full border border-blue-300/30 bg-slate-900 px-3 py-1 text-xs tracking-widest text-blue-200'>
              COMPUTE
            </span>
          </div>
        </div>
      </header>
      <section
        aria-labelledby='product-scope-heading'
        className='mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-24 lg:px-12 2xl:px-16'
      >
        <div className='grid gap-5 md:grid-cols-2 md:items-end'>
          <div>
            <p className='text-primary text-xs font-semibold tracking-[0.18em] uppercase'>
              PRODUCTS / 01
            </p>
            <h2
              id='product-scope-heading'
              className='mt-3 text-3xl font-semibold tracking-tight sm:text-4xl'
            >
              {t('Compute products')}
            </h2>
          </div>
          <p className='text-muted-foreground max-w-xl leading-relaxed'>
            {t(
              'From GPU resources to scheduling, explore products for different computing needs.'
            )}
          </p>
        </div>
        <div className='mt-10 grid gap-4 md:grid-cols-3'>
          {PRODUCTS.map((item) => (
            <article
              key={item.number}
              className='border-border bg-card flex min-h-64 flex-col rounded-2xl border p-6 sm:p-7'
            >
              <div className='flex items-start justify-between'>
                <div className='bg-primary/10 text-primary flex size-12 items-center justify-center rounded-xl'>
                  <item.icon aria-hidden='true' className='size-6' />
                </div>
                <span className='text-muted-foreground text-sm'>
                  {item.number}
                </span>
              </div>
              <h3 className='mt-8 text-xl font-semibold'>{t(item.titleKey)}</h3>
              <p className='text-muted-foreground mt-3 flex-1 text-sm leading-relaxed'>
                {t(item.descriptionKey)}
              </p>
              <p className='text-primary mt-6 text-sm font-medium'>
                {t(item.detailKey)}
              </p>
              <Dialog
                title={t(item.titleKey)}
                description={t(
                  'These configurations are examples only and do not represent actual availability or pricing.'
                )}
                trigger={
                  <Button
                    variant='outline'
                    className='mt-5 w-full justify-between'
                    aria-label={`${t('View resource details')} - ${t(item.titleKey)}`}
                  >
                    {t('View resource details')}
                    <ArrowRight aria-hidden='true' className='size-4' />
                  </Button>
                }
              >
                <p className='text-muted-foreground mb-3 text-xs font-semibold tracking-wider uppercase'>
                  {t('Example resources')}
                </p>
                <div className='grid gap-3'>
                  {item.resources.map((resource) => (
                    <div
                      key={
                        'name' in resource ? resource.name : resource.nameKey
                      }
                      className='border-border bg-muted/30 rounded-xl border p-4'
                    >
                      <p className='font-semibold'>
                        {'name' in resource
                          ? resource.name
                          : t(resource.nameKey)}
                      </p>
                      <p className='text-muted-foreground mt-1 text-sm leading-relaxed'>
                        {t(resource.descriptionKey)}
                      </p>
                    </div>
                  ))}
                </div>
              </Dialog>
            </article>
          ))}
        </div>
      </section>
      <section
        aria-labelledby='product-path-heading'
        className='border-primary/10 bg-primary/5 border-y px-5 py-16 sm:px-8 sm:py-24 lg:px-12 2xl:px-16'
      >
        <div className='mx-auto max-w-7xl'>
          <p className='text-primary text-xs font-semibold tracking-[0.18em] uppercase'>
            USE CASES / 02
          </p>
          <h2
            id='product-path-heading'
            className='mt-3 text-3xl font-semibold tracking-tight sm:text-4xl'
          >
            {t('Built around your workloads')}
          </h2>
          <p className='text-muted-foreground mt-4 max-w-2xl leading-relaxed'>
            {t(
              'Find the right direction for your next compute-intensive project.'
            )}
          </p>
          <div className='border-primary/15 mt-10 grid border-t sm:grid-cols-2 lg:grid-cols-4'>
            {SCENARIOS.map((item) => (
              <article
                key={item.titleKey}
                className='border-primary/15 border-b py-7 pr-6 sm:pr-8 lg:border-b-0'
              >
                <Sparkles aria-hidden='true' className='text-primary size-5' />
                <h3 className='mt-5 text-lg font-semibold'>
                  {t(item.titleKey)}
                </h3>
                <p className='text-muted-foreground mt-3 text-sm leading-relaxed'>
                  {t(item.descriptionKey)}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>
    </ProductPortal>
  )
}
