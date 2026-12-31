import { Link } from '@tanstack/react-router'
import {
  ArrowUpRight,
  Film,
  FolderOpen,
  Image,
  Network,
  PenLine,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { buttonVariants } from '@/components/ui/button'
import type {
  CatalogProduct,
  ProductDefinition,
} from '@/features/platform-catalog'
import { cn } from '@/lib/utils'

import {
  ProductArrow,
  ProductIcon,
  ProductPortal,
  ProductStage,
} from './product-portal'

const CAPABILITIES = [
  {
    icon: Image,
    titleKey: 'Image generation',
    descriptionKey:
      'Generate a single image quickly with text, reference images and the same personal balance.',
  },
  {
    icon: Film,
    titleKey: 'Video generation',
    descriptionKey:
      'Create short videos, use reference images or videos, and continue generation from a previous result.',
  },
  {
    icon: Network,
    titleKey: 'Infinite canvas workflows',
    descriptionKey:
      'Connect copy, image, video and white-model nodes when a simple prompt needs a complete production flow.',
  },
  {
    icon: FolderOpen,
    titleKey: 'Resource library',
    descriptionKey:
      'Review generated images, videos and copy in one place before downloading or reusing them.',
  },
] as const

export function InfiniteCanvasLanding(props: {
  product: ProductDefinition
  access?: CatalogProduct
}) {
  const { t } = useTranslation()
  return (
    <ProductPortal product={props.product} fullBleed>
      <header className='border-primary/15 via-background relative isolate overflow-hidden border-b bg-linear-to-br from-fuchsia-500/15 to-cyan-500/10 px-5 pt-24 pb-14 sm:px-8 md:pt-36 lg:px-12 lg:pb-20 2xl:px-16'>
        <div className='pointer-events-none absolute -top-32 -right-24 -z-10 size-[34rem] rounded-full bg-fuchsia-500/15 blur-3xl' />
        <div className='grid items-center gap-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,.95fr)] lg:gap-16'>
          <div>
            <div className='flex flex-wrap items-center gap-3'>
              <ProductIcon id={props.product.id} />
              <ProductStage stage={props.product.releaseStage} />
            </div>
            <h1 className='mt-6 text-4xl leading-tight font-semibold tracking-tight sm:text-5xl xl:text-6xl'>
              {t('Infinite canvas')}
            </h1>
            <p className='mt-5 max-w-2xl text-2xl leading-snug font-medium text-balance text-fuchsia-900 sm:text-3xl dark:text-fuchsia-200'>
              {t(
                'A separate creative workspace for images, videos and complete visual workflows.'
              )}
            </p>
            <p className='text-foreground/75 mt-5 max-w-2xl text-base leading-relaxed sm:text-lg'>
              {t(props.product.descriptionKey)}
            </p>
            <div className='mt-8 flex flex-wrap items-center gap-3'>
              <Link
                to='/canvas'
                className={cn(
                  buttonVariants({ size: 'lg' }),
                  'h-auto min-h-12 gap-3 px-5 py-3'
                )}
              >
                {t('Open infinite canvas')}
                <ProductArrow />
              </Link>
              <Link
                to='/canvas/image'
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'lg' }),
                  'h-auto min-h-12 gap-3 px-5 py-3'
                )}
              >
                {t('Generate an image')}
                <ArrowUpRight aria-hidden='true' />
              </Link>
              <Link
                to='/canvas/video'
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'lg' }),
                  'h-auto min-h-12 gap-3 px-5 py-3'
                )}
              >
                {t('Generate a video')}
                <ArrowUpRight aria-hidden='true' />
              </Link>
            </div>
            {props.access?.operationStatus === 'available' && (
              <p className='text-foreground/65 mt-4 text-sm'>
                {t(
                  'All model requests use the signed-in user balance and existing AIToken billing rules.'
                )}
              </p>
            )}
          </div>
          <div className='bg-background/75 rounded-3xl border border-fuchsia-300/50 p-4 shadow-2xl shadow-fuchsia-500/10 backdrop-blur sm:p-6'>
            <div className='border-primary/15 bg-primary/5 rounded-2xl border p-5 sm:p-7'>
              <div className='flex items-center gap-3'>
                <PenLine className='text-fuchsia-600' aria-hidden='true' />
                <span className='font-semibold'>
                  {t('One creative workspace')}
                </span>
              </div>
              <div className='mt-6 grid gap-3 sm:grid-cols-2'>
                {CAPABILITIES.map((item) => {
                  const Icon = item.icon
                  return (
                    <div
                      key={item.titleKey}
                      className='border-primary/15 bg-background rounded-2xl border p-4'
                    >
                      <Icon
                        className='text-primary size-5'
                        aria-hidden='true'
                      />
                      <h2 className='mt-3 font-semibold'>{t(item.titleKey)}</h2>
                      <p className='text-foreground/65 mt-2 text-sm leading-relaxed'>
                        {t(item.descriptionKey)}
                      </p>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      </header>
      <section className='grid gap-7 px-5 py-12 sm:px-8 sm:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)] lg:gap-16 lg:px-12 2xl:px-16'>
        <h2 className='text-2xl font-semibold tracking-tight sm:text-3xl'>
          {t('How the workspace is organized')}
        </h2>
        <ol className='divide-primary/15 border-primary/15 divide-y border-t'>
          {[
            [
              'Generate',
              'Start with one image, video or copy request when you want a fast result.',
            ],
            [
              'Compose',
              'Open the infinite canvas when you need references, nodes, white models and connected steps.',
            ],
            [
              'Review',
              'Use the resource library to revisit, download and reuse generated results.',
            ],
          ].map(([title, description], index) => (
            <li
              key={title}
              className='grid gap-3 py-6 sm:grid-cols-[4rem_minmax(0,1fr)] sm:gap-7'
            >
              <span className='text-primary text-3xl font-semibold tabular-nums'>
                0{index + 1}
              </span>
              <div>
                <h3 className='text-xl font-semibold'>{t(title)}</h3>
                <p className='text-foreground/70 mt-2 max-w-2xl leading-relaxed'>
                  {t(description)}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </ProductPortal>
  )
}
