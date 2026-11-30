import { getRouteApi } from '@tanstack/react-router'
import { ArrowDown, ArrowRight } from 'lucide-react'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { buttonVariants } from '@/components/ui/button'
import { PRODUCTS } from '@/features/platform-catalog'
import { cn } from '@/lib/utils'

import acceleratorImage from './compute-accelerator.webp'
import { ComputeMarketCatalog } from './compute-market-catalog'
import {
  COMPUTE_ACCELERATORS,
  COMPUTE_STEPS,
  type ComputeAccelerator,
} from './compute-market-data'
import { ComputeMarketWizard } from './compute-market-wizard'
import { ComputeSelectionGuide } from './compute-selection-guide'
import { ProductPortal } from './product-portal'

import './market-layout.css'

const compute = PRODUCTS.find((product) => product.id === 'compute')
const marketRoute = getRouteApi('/compute-market/')

export function ComputeMarket() {
  const { t } = useTranslation()
  const search = marketRoute.useSearch()
  const navigate = marketRoute.useNavigate()
  const accelerator = COMPUTE_ACCELERATORS.find(
    (item) => item.id === search.accelerator
  )
  const heading = useRef<HTMLHeadingElement>(null)

  function openSpecification(item: ComputeAccelerator) {
    void navigate({ search: { accelerator: item.id } })
  }

  async function returnToMarket() {
    await navigate({ search: { accelerator: undefined }, replace: true })
    requestAnimationFrame(() => heading.current?.focus())
  }

  return (
    <ProductPortal product={compute} fullBleed noWash>
      <div className='bg-muted/35 min-h-svh pt-[calc(var(--app-header-height)+1.25rem)] pb-16 sm:pt-[calc(var(--app-header-height)+1.75rem)]'>
        <div className='product-market-width'>
          <div hidden={!!accelerator}>
            <header className='relative isolate overflow-hidden rounded-[1.5rem] bg-[#0b1530] text-white'>
              <img
                src={acceleratorImage}
                className='compute-market-hero-media pointer-events-none absolute inset-0 -z-20 h-full w-full object-cover object-[69%_54%] sm:object-[75%_54%]'
                alt=''
                fetchPriority='high'
              />
              <div
                aria-hidden='true'
                className='pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(90deg,#0b1530_0%,rgba(11,21,48,.96)_24%,rgba(11,21,48,.84)_44%,rgba(11,21,48,.14)_79%)] max-sm:bg-[linear-gradient(90deg,rgba(11,21,48,.98),rgba(11,21,48,.76))]'
              />
              <div className='max-w-[42rem] px-6 py-9 sm:px-10 sm:py-12 lg:px-14'>
                <h1
                  ref={heading}
                  tabIndex={-1}
                  className='text-4xl font-semibold tracking-tight outline-none sm:text-5xl 2xl:text-6xl'
                >
                  {t('Compute market')}
                </h1>
                <p className='mt-4 max-w-md text-base leading-7 text-slate-200 sm:text-lg'>
                  {t(
                    'Compare GPU, NPU, and MLU configurations for model training, inference, and creative production.'
                  )}
                </p>
                <div className='mt-7 flex flex-wrap items-center gap-2.5'>
                  <a
                    href='#compute-resources'
                    className={cn(
                      buttonVariants(),
                      'min-h-11 bg-indigo-100 px-4 text-slate-950 hover:bg-white'
                    )}
                  >
                    {t('Browse resources')}
                    <ArrowDown aria-hidden='true' />
                  </a>
                  <a
                    href='#compute-selection-guide'
                    className={cn(
                      buttonVariants({ variant: 'ghost' }),
                      'min-h-11 px-3 text-slate-100 hover:bg-white/12 hover:text-white'
                    )}
                  >
                    {t('View the selection guide')}
                    <ArrowRight aria-hidden='true' />
                  </a>
                </div>
                <p className='mt-4 text-sm text-slate-300'>
                  {t('Final pricing and availability are confirmed offline.')}
                </p>
              </div>
            </header>

            <ol
              aria-label={t('Compute rental journey')}
              className='bg-card border-border/80 mt-4 grid grid-cols-2 gap-y-4 rounded-2xl border px-4 py-4 sm:gap-y-5 sm:px-6 md:grid-cols-4 md:py-5'
            >
              {COMPUTE_STEPS.map((step, index) => (
                <li
                  key={step.titleKey}
                  className='flex min-w-0 items-start gap-2 pr-2 sm:gap-3 md:pr-4'
                >
                  <span
                    aria-hidden='true'
                    className='bg-primary/8 text-primary mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg sm:size-9'
                  >
                    <step.icon className='size-4' />
                  </span>
                  <div className='min-w-0'>
                    <p className='text-sm leading-5 font-semibold'>
                      <span className='text-muted-foreground mr-1.5 tabular-nums'>
                        {index + 1}.
                      </span>
                      {t(step.titleKey)}
                    </p>
                    <p className='text-muted-foreground mt-1 text-xs leading-5'>
                      {t(step.descriptionKey)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>

            <ComputeMarketCatalog onSelect={openSpecification} />
            <ComputeSelectionGuide />
          </div>

          {accelerator && (
            <ComputeMarketWizard
              key={accelerator.id}
              accelerator={accelerator}
              onBack={returnToMarket}
            />
          )}
        </div>
      </div>
    </ProductPortal>
  )
}
