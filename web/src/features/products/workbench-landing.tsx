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
import { ArrowDown, ArrowUpRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { buttonVariants } from '@/components/ui/button'
import type {
  CatalogProduct,
  ProductDefinition,
} from '@/features/platform-catalog'
import { cn } from '@/lib/utils'

import { OPERATION_STATUS_KEYS } from './product-copy'
import { ProductPortal } from './product-portal'
import { WorkbenchJourney } from './workbench-journey'

import './workbench.css'

const CAPABILITIES = [
  {
    titleKey: 'Give an Agent a clear role',
    descriptionKey:
      'Define its instructions, choose a model, and set the input and expected output. A focused Agent has a specific job and a clear standard of success.',
  },
  {
    titleKey: 'Build with context and tools',
    descriptionKey:
      'Retrieve source passages from your knowledge bases, process text with workflow tools, and attach reusable instruction Skills to your Agents.',
  },
  {
    titleKey: 'Let specialists collaborate',
    descriptionKey:
      'Connect Agents in a workflow, route work between branches and combine their outputs. The illustration above shows how specialist roles can contribute to one result.',
  },
  {
    titleKey: 'Keep execution visible and controlled',
    descriptionKey:
      'Versioned configuration, run status, activity, cancellation, and usage records help you understand what ran and follow the result.',
  },
] as const

export function WorkbenchLanding(props: {
  product: ProductDefinition
  access?: CatalogProduct
}) {
  const { t } = useTranslation()
  return (
    <ProductPortal product={props.product} fullBleed noWash>
      <header className='workbench-intro workbench-width'>
        <div>
          <div>
            <h1 className='workbench-title'>
              {t('Agents turn a question into completed work.')}
            </h1>
            <div className='workbench-intro-details'>
              <p className='text-muted-foreground max-w-3xl text-base leading-relaxed'>
                {t(
                  'An Agent combines a model, instructions, and context to work toward a goal. The workbench is where you define it, test it, publish a version, and follow its runs.'
                )}
              </p>
              <div className='flex shrink-0 flex-wrap gap-3'>
                {props.access?.operation && (
                  <Link
                    to={props.access.operation.href}
                    className={cn(
                      buttonVariants({ size: 'lg' }),
                      'h-auto min-h-12 gap-2 py-3 whitespace-normal'
                    )}
                  >
                    {t(props.access.operation.titleKey)}
                    <ArrowUpRight aria-hidden='true' className='size-4' />
                  </Link>
                )}
                <a
                  href='#agent-journey'
                  className={cn(
                    buttonVariants({ variant: 'outline', size: 'lg' }),
                    'h-auto min-h-12 gap-2 py-3 whitespace-normal'
                  )}
                >
                  {t('Watch Agents work together')}
                  <ArrowDown aria-hidden='true' className='size-4' />
                </a>
              </div>
            </div>
            {props.access &&
              !props.access.operation &&
              props.access.operationStatus !== 'planned' && (
                <p role='status' className='text-muted-foreground mt-4 text-sm'>
                  {t(OPERATION_STATUS_KEYS[props.access.operationStatus])}
                </p>
              )}
          </div>
        </div>
      </header>
      <WorkbenchJourney />
      <section
        id='product-scope-heading'
        aria-labelledby='agent-capabilities-heading'
        className='workbench-width grid gap-8 py-14 sm:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-16'
      >
        <div>
          <h2
            id='agent-capabilities-heading'
            className='text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl'
          >
            {t('What makes an Agent useful')}
          </h2>
          <p className='text-muted-foreground mt-4 max-w-prose text-base leading-relaxed'>
            {t(
              'A good result needs more than a model response: clear instructions, relevant context, a deliberate workflow, and a way to check the outcome.'
            )}
          </p>
        </div>
        <dl className='divide-primary/15 border-primary/15 divide-y border-t'>
          {CAPABILITIES.map((capability) => (
            <div
              key={capability.titleKey}
              className='py-6 first:pt-6 last:pb-0'
            >
              <dt className='text-lg font-semibold'>
                {t(capability.titleKey)}
              </dt>
              <dd className='text-muted-foreground mt-2 max-w-prose text-base leading-relaxed'>
                {t(capability.descriptionKey)}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section
        id='product-path-heading'
        aria-labelledby='workbench-now-heading'
        className='border-primary/15 bg-primary/4 border-t'
      >
        <div className='workbench-width grid gap-7 py-14 sm:py-16 lg:grid-cols-2 lg:gap-16'>
          <div>
            <h2
              id='workbench-now-heading'
              className='text-2xl font-semibold tracking-tight sm:text-3xl'
            >
              {t('Inside the workbench today')}
            </h2>
            <p className='text-muted-foreground mt-4 max-w-prose text-base leading-relaxed'>
              {t(
                'Create Agents and workflows in personal or team workspaces, configure their models and resources, and publish versions. Start a task and inspect its output, execution history and usage.'
              )}
            </p>
          </div>
          <div>
            <h3 className='text-lg font-semibold'>
              {t('Resources that work with your Agents')}
            </h3>
            <p className='text-muted-foreground mt-4 max-w-prose text-base leading-relaxed'>
              {t(
                'Use Skills for reusable instructions, workflow tools for text processing, and knowledge bases for source retrieval. Manage MCP connections and explicitly confirm individual tool calls in your workspace.'
              )}
            </p>
          </div>
        </div>
      </section>
    </ProductPortal>
  )
}
