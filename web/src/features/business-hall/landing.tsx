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
import { Link } from '@tanstack/react-router'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ClipboardList,
  GitBranch,
  ListChecks,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { PublicLayout } from '@/components/layout'
import { Footer } from '@/components/layout/components/footer'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { BusinessHallHeader } from './header'
import { businessCenterIntros, businessHallOverview } from './intro-content'
import { businessAreas, type BusinessArea } from './navigation'

const centerIcons = {
  tasks: ClipboardList,
  runs: ListChecks,
  dispatch: GitBranch,
  approvals: ShieldCheck,
  bounties: Users,
}

const deliveryOrder = ['tasks', 'dispatch', 'runs', 'approvals'] as const

function PlanningNote() {
  const { t } = useTranslation()
  return (
    <p className='text-muted-foreground max-w-2xl text-sm leading-relaxed'>
      {t(
        'This page introduces planned capabilities. The centers are not yet open for use.'
      )}
    </p>
  )
}

function CollaborationFlow() {
  const { t } = useTranslation()
  return (
    <section
      aria-labelledby='business-flow-heading'
      className='bg-primary/5 rounded-2xl border p-6 sm:p-8'
    >
      <h2 id='business-flow-heading' className='text-xl font-semibold'>
        {t('From a request to a delivery')}
      </h2>
      <p className='text-muted-foreground mt-2 text-sm leading-relaxed'>
        {t(
          'A planned collaboration flow, with people in control at each decision.'
        )}
      </p>
      <ol className='mt-6'>
        {deliveryOrder.map((id, index) => {
          const area = businessAreas.find((item) => item.id === id)
          if (!area) return null
          const Icon = centerIcons[id]
          return (
            <li key={id}>
              <Link
                to='/business'
                search={{ area: id }}
                className='group hover:bg-background/80 focus-visible:ring-ring flex gap-4 rounded-lg px-2 py-3 transition-colors focus-visible:ring-2 focus-visible:outline-none'
              >
                <Icon
                  className='text-primary mt-0.5 size-5 shrink-0'
                  aria-hidden='true'
                />
                <div className='min-w-0 flex-1'>
                  <div className='flex items-center justify-between gap-3'>
                    <h3 className='font-semibold'>{t(area.title)}</h3>
                    <ArrowRight
                      className='text-muted-foreground size-4 shrink-0'
                      aria-hidden='true'
                    />
                  </div>
                  <p className='text-muted-foreground mt-1 text-sm leading-relaxed'>
                    {t(area.description)}
                  </p>
                </div>
              </Link>
              {index < deliveryOrder.length - 1 && (
                <ArrowDown
                  className='text-primary/50 my-1 ml-2.5 size-4'
                  aria-hidden='true'
                />
              )}
            </li>
          )
        })}
      </ol>
      <div className='mt-5 border-t pt-5'>
        <Link
          to='/business'
          search={{ area: 'bounties' }}
          className='hover:text-foreground focus-visible:ring-ring inline-flex min-h-11 items-center gap-3 rounded-sm font-semibold focus-visible:ring-2 focus-visible:outline-none'
        >
          <Users className='size-5' aria-hidden='true' />
          {t('Team request board')}
          <ArrowRight className='size-4' aria-hidden='true' />
        </Link>
        <p className='text-muted-foreground mt-1 text-sm leading-relaxed'>
          {t(
            'Team requests connect people with work before it enters the delivery flow.'
          )}
        </p>
      </div>
    </section>
  )
}

function BusinessOverview() {
  const { t } = useTranslation()
  return (
    <>
      <div className='grid items-center gap-12 pb-16 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:pb-24'>
        <div>
          <h1 className='max-w-xl text-4xl leading-tight font-semibold tracking-tight text-balance sm:text-5xl lg:text-[3.5rem]'>
            {t(businessHallOverview.headline)}
          </h1>
          <Badge variant='outline' className='mt-6'>
            {t('Planned')}
          </Badge>
          <p className='text-muted-foreground mt-5 max-w-xl text-base leading-loose sm:text-lg'>
            {t(businessHallOverview.description)}
          </p>
          <a
            href='#business-centers'
            className={cn(
              buttonVariants(),
              'bg-foreground text-background mt-8 min-h-12 gap-3 px-6 [a]:hover:bg-foreground/90'
            )}
          >
            {t('Browse center introductions')}
            <ArrowDown className='size-4' aria-hidden='true' />
          </a>
          <div className='mt-6'>
            <PlanningNote />
          </div>
        </div>
        <CollaborationFlow />
      </div>
      <section
        id='business-centers'
        aria-labelledby='business-centers-heading'
        className='scroll-mt-24 border-t pt-12 sm:pt-16'
      >
        <div className='mb-4 flex flex-wrap items-end justify-between gap-4 sm:mb-8'>
          <h2
            id='business-centers-heading'
            className='text-2xl font-semibold tracking-tight text-balance sm:text-3xl'
          >
            {t('Five centers. One shared direction.')}
          </h2>
          <p className='text-muted-foreground text-sm'>
            {t('One workspace, connected responsibilities')}
          </p>
        </div>
        <div>
          {businessAreas.map((area) => {
            const intro = businessCenterIntros[area.id]
            const Icon = centerIcons[area.id]
            return (
              <Link
                key={area.id}
                to='/business'
                search={{ area: area.id }}
                className='group hover:bg-muted/40 focus-visible:ring-ring grid gap-4 border-b py-7 transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset sm:py-9 lg:grid-cols-[13rem_1fr_auto] lg:items-start lg:gap-8'
              >
                <div className='flex items-center gap-3'>
                  <Icon
                    className='text-primary size-5 shrink-0'
                    aria-hidden='true'
                  />
                  <h3 className='text-xl font-semibold'>{t(area.title)}</h3>
                </div>
                <div className='max-w-2xl'>
                  <p className='font-medium'>{t(intro.headline)}</p>
                  <p className='text-muted-foreground mt-2 text-sm leading-loose'>
                    {t(intro.description)}
                  </p>
                </div>
                <span className='text-foreground flex min-h-6 items-center gap-2 text-sm font-medium'>
                  {t('View center introduction')}
                  <ArrowRight className='size-4 shrink-0' aria-hidden='true' />
                </span>
              </Link>
            )
          })}
        </div>
      </section>
    </>
  )
}

function BusinessCenterDetail({ area }: { area: BusinessArea }) {
  const { t } = useTranslation()
  const selectedArea = businessAreas.find((item) => item.id === area)
  const intro = businessCenterIntros[area]
  const Icon = centerIcons[area]
  if (!selectedArea) return null

  return (
    <>
      <Link
        to='/business'
        search={{ area: undefined }}
        className='text-muted-foreground hover:text-foreground focus-visible:ring-ring mb-8 inline-flex min-h-11 items-center gap-2 rounded-sm text-sm focus-visible:ring-2 focus-visible:outline-none'
      >
        <ArrowLeft className='size-4' aria-hidden='true' />
        {t('Back to Business Hall')}
      </Link>
      <div className='grid gap-8 border-b pb-12 lg:grid-cols-[1fr_20rem] lg:items-end lg:gap-16 lg:pb-16'>
        <div>
          <div className='flex flex-wrap items-center gap-4'>
            <Icon className='text-primary size-8 shrink-0' aria-hidden='true' />
            <h1 className='text-3xl leading-tight font-semibold tracking-tight sm:text-4xl'>
              {t(selectedArea.title)}
            </h1>
            <Badge variant='outline'>{t('Planned')}</Badge>
          </div>
          <p className='mt-7 max-w-3xl text-2xl leading-snug font-medium tracking-tight text-balance sm:text-3xl'>
            {t(intro.headline)}
          </p>
          <p className='text-muted-foreground mt-5 max-w-3xl text-base leading-loose'>
            {t(intro.description)}
          </p>
        </div>
        <aside
          className='bg-muted/40 rounded-xl p-6'
          aria-labelledby='business-audience-heading'
        >
          <h2 id='business-audience-heading' className='font-semibold'>
            {t('Designed for')}
          </h2>
          <p className='text-muted-foreground mt-3 text-sm leading-loose'>
            {t(intro.audience)}
          </p>
        </aside>
      </div>
      <section
        aria-labelledby='business-capabilities-heading'
        className='grid gap-6 py-12 lg:grid-cols-[15rem_1fr] lg:gap-16 lg:py-16'
      >
        <h2
          id='business-capabilities-heading'
          className='text-2xl font-semibold tracking-tight'
        >
          {t('Planned capabilities')}
        </h2>
        <div className='divide-y'>
          {intro.capabilities.map((capability) => (
            <div key={capability.title} className='py-6 first:pt-0 last:pb-0'>
              <h3 className='text-lg font-semibold'>{t(capability.title)}</h3>
              <p className='text-muted-foreground mt-2 max-w-3xl text-base leading-loose'>
                {t(capability.description)}
              </p>
            </div>
          ))}
        </div>
      </section>
      <section
        aria-labelledby='business-steps-heading'
        className='bg-primary/5 rounded-2xl border p-6 sm:p-8 lg:p-10'
      >
        <h2
          id='business-steps-heading'
          className='text-2xl font-semibold tracking-tight'
        >
          {t('How it would work')}
        </h2>
        <ol className='mt-8 grid gap-8 md:grid-cols-3 md:gap-10'>
          {intro.steps.map((step, index) => (
            <li key={step.title} className='min-w-0'>
              <div className='mb-4 flex items-center gap-4' aria-hidden='true'>
                <span className='text-foreground border-primary/25 flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold'>
                  {index + 1}
                </span>
                {index < intro.steps.length - 1 && (
                  <span className='bg-primary/15 hidden h-px w-full md:block' />
                )}
              </div>
              <h3 className='font-semibold'>{t(step.title)}</h3>
              <p className='text-muted-foreground mt-2 text-sm leading-loose'>
                {t(step.description)}
              </p>
            </li>
          ))}
        </ol>
      </section>
      <section
        aria-labelledby='business-example-heading'
        className='grid gap-6 border-b py-12 lg:grid-cols-[15rem_1fr] lg:gap-16 lg:py-16'
      >
        <h2
          id='business-example-heading'
          className='text-2xl font-semibold tracking-tight'
        >
          {t('Planning example')}
        </h2>
        <div>
          <h3 className='text-xl font-semibold'>{t(intro.example.title)}</h3>
          <p className='text-muted-foreground mt-3 max-w-3xl text-base leading-loose'>
            {t(intro.example.description)}
          </p>
          <dl className='mt-6 grid gap-2 sm:grid-cols-[auto_1fr] sm:gap-6'>
            <dt className='text-sm font-semibold'>{t('Intended outcome')}</dt>
            <dd className='text-muted-foreground text-sm leading-relaxed'>
              {t(intro.example.result)}
            </dd>
          </dl>
        </div>
      </section>
      <nav aria-label={t('Explore another center')} className='pt-10'>
        <h2 className='text-lg font-semibold'>{t('Explore another center')}</h2>
        <div className='mt-4 flex flex-wrap gap-x-6 gap-y-2'>
          {businessAreas
            .filter((item) => item.id !== area)
            .map((item) => (
              <Link
                key={item.id}
                to='/business'
                search={{ area: item.id }}
                className='text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex min-h-11 items-center gap-2 rounded-sm text-sm focus-visible:ring-2 focus-visible:outline-none'
              >
                {t(item.title)}
                <ArrowRight className='size-4' aria-hidden='true' />
              </Link>
            ))}
        </div>
      </nav>
      <div className='mt-8'>
        <PlanningNote />
      </div>
    </>
  )
}

export function BusinessHallLanding(props: { area?: BusinessArea }) {
  return (
    <PublicLayout showMainContainer={false} header={<BusinessHallHeader />}>
      <main
        id='content'
        className='mx-auto min-h-svh w-full max-w-7xl px-5 pt-28 pb-16 sm:px-8 lg:px-12 lg:pt-32 lg:pb-24'
      >
        {props.area ? (
          <BusinessCenterDetail key={props.area} area={props.area} />
        ) : (
          <BusinessOverview />
        )}
      </main>
      <Footer />
    </PublicLayout>
  )
}
