import {
  ArrowDown,
  ArrowRight,
  Globe2,
  LockKeyhole,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { ResourceCapabilities } from './overview-capabilities'
import { ResourceOverviewStats } from './overview-stats'

export function ResourceHallOverview() {
  const { t } = useTranslation()
  return (
    <div className='mx-auto w-full max-w-7xl px-5 pt-10 pb-16 sm:px-8 sm:pt-14 lg:px-12 lg:pb-24'>
      <header className='grid items-center gap-10 pb-14 lg:grid-cols-[1.15fr_1fr] lg:gap-16 lg:pb-20'>
        <div>
          <h1 className='max-w-2xl text-4xl leading-[1.2] font-semibold tracking-tight text-balance sm:text-5xl xl:text-[3.25rem]'>
            <span className='block'>{t('Give your Agents')}</span>{' '}
            <span className='block'>
              {t('methods, tools and connections.')}
            </span>
          </h1>
          <p className='text-muted-foreground mt-6 max-w-xl text-base leading-loose sm:text-lg'>
            {t(
              'Turn useful instructions, repeatable operations and service connections into resources you can reuse. Discover, understand and create them here; choose how to use them in your Agent workspace.'
            )}
          </p>
          <div className='mt-8 flex flex-wrap items-center gap-3'>
            <a
              href='#resource-categories'
              className={cn(
                buttonVariants({ size: 'lg' }),
                'bg-foreground text-background hover:bg-foreground/90 min-h-11 rounded-full px-6'
              )}
            >
              {t('Explore resource capabilities')}
              <ArrowDown className='size-4' aria-hidden='true' />
            </a>
            <a
              href='#resource-journey'
              className='focus-visible:ring-ring inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none'
            >
              {t('How to use resources')}
              <ArrowRight className='size-4' aria-hidden='true' />
            </a>
          </div>
        </div>
        <ResourceOverviewStats />
      </header>

      <ResourceCapabilities />

      <section
        id='resource-journey'
        aria-labelledby='resource-journey-heading'
        className='scroll-mt-28 border-t py-12 sm:py-16'
      >
        <div className='grid gap-4 lg:grid-cols-[1fr_1.2fr] lg:gap-16'>
          <h2
            id='resource-journey-heading'
            className='text-2xl font-semibold tracking-tight text-balance sm:text-3xl'
          >
            {t('From a reusable resource to a working capability.')}
          </h2>
          <p className='text-muted-foreground max-w-2xl leading-loose'>
            {t(
              'The hall supplies resources. Your workspace decides where they are used: instructions for Agents, tool steps for workflows, and authorized connections for external services.'
            )}
          </p>
        </div>
        <ol className='mt-9 grid gap-8 sm:grid-cols-3 sm:gap-6'>
          {[
            {
              title: 'Find the right resource',
              text: 'Choose a category, compare official and personal contributions, then inspect the description, publisher and full content before use.',
            },
            {
              title: 'Configure it for your task',
              text: 'Select Skills in Agent instructions, add tools to workflow nodes, or configure an MCP connection and its credentials in your workspace.',
            },
            {
              title: 'Use, refine and share',
              text: 'Run the configured task or manually call a connected MCP tool. Improve your own resources and choose whether to publish them for everyone.',
            },
          ].map((step, index) => (
            <li key={step.title} className='border-t pt-5'>
              <div className='flex items-center gap-3'>
                <span
                  className='text-muted-foreground text-sm tabular-nums'
                  aria-hidden='true'
                >
                  {index + 1}
                </span>
                <h3 className='text-lg font-semibold'>{t(step.title)}</h3>
              </div>
              <p className='text-muted-foreground mt-3 text-sm leading-loose'>
                {t(step.text)}
              </p>
            </li>
          ))}
        </ol>
      </section>

      <section
        aria-labelledby='resource-sharing-heading'
        className='border-t pt-12 sm:pt-16'
      >
        <h2
          id='resource-sharing-heading'
          className='text-2xl font-semibold tracking-tight sm:text-3xl'
        >
          {t('Know the source. Control the reach.')}
        </h2>
        <p className='text-muted-foreground mt-4 max-w-3xl leading-loose'>
          {t(
            'Official and personal describe who provides a resource. Public and private describe who can use it. These are two separate attributes.'
          )}
        </p>
        <div className='mt-9 grid gap-10 lg:grid-cols-2 lg:gap-16'>
          <div>
            <h3 className='mb-5 text-lg font-semibold'>
              {t('Resource provenance')}
            </h3>
            <dl className='space-y-5'>
              <div className='grid grid-cols-[1.25rem_1fr] gap-x-3'>
                <ShieldCheck
                  className='mt-1 size-5 text-blue-700 dark:text-blue-300'
                  aria-hidden='true'
                />
                <dt className='font-medium'>{t('Official resources')}</dt>
                <dd className='text-muted-foreground col-start-2 mt-1 text-sm leading-loose'>
                  {t(
                    'Provided by the platform with a visible publisher, version and resource content. Review the details and choose what fits your task.'
                  )}
                </dd>
              </div>
              <div className='grid grid-cols-[1.25rem_1fr] gap-x-3'>
                <UserRound
                  className='mt-1 size-5 text-blue-700 dark:text-blue-300'
                  aria-hidden='true'
                />
                <dt className='font-medium'>{t('Personal contributions')}</dt>
                <dd className='text-muted-foreground col-start-2 mt-1 text-sm leading-loose'>
                  {t(
                    'Create or import your own Skills, tool compositions and MCP templates within a category. Your published resources join the public catalog with your authorship.'
                  )}
                </dd>
              </div>
            </dl>
          </div>
          <div>
            <h3 className='mb-5 text-lg font-semibold'>
              {t('Visibility and ownership')}
            </h3>
            <dl className='space-y-5'>
              <div className='grid grid-cols-[1.25rem_1fr] gap-x-3'>
                <LockKeyhole
                  className='text-muted-foreground mt-1 size-5'
                  aria-hidden='true'
                />
                <dt className='font-medium'>{t('Private by default')}</dt>
                <dd className='text-muted-foreground col-start-2 mt-1 text-sm leading-loose'>
                  {t(
                    'New resources start private. Only you can use them in your personal Agent workspace.'
                  )}
                </dd>
              </div>
              <div className='grid grid-cols-[1.25rem_1fr] gap-x-3'>
                <Globe2
                  className='text-muted-foreground mt-1 size-5'
                  aria-hidden='true'
                />
                <dt className='font-medium'>{t('Public when you choose')}</dt>
                <dd className='text-muted-foreground col-start-2 mt-1 text-sm leading-loose'>
                  {t(
                    'Publishing shares the complete resource with everyone in the hall. Keep account credentials in workspace connections, outside shared resource content.'
                  )}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>
    </div>
  )
}
