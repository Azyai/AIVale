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
import { ArrowRight } from 'lucide-react'
import { useEffect, useRef, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { buttonVariants } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { ProductDefinition } from '@/features/platform-catalog'
import { toIntlLocale } from '@/i18n/languages'
import { cn } from '@/lib/utils'

import { COMPUTE_ACCELERATORS } from './compute-market-data'
import {
  COMPUTE_PROFILES,
  type ComputeProfileId,
} from './compute-market-performance'
import {
  COMPUTE_PORTAL_NS,
  PORTAL_CRITERIA,
  PORTAL_FAQS,
  PORTAL_STEPS,
  PORTAL_WORKLOADS,
} from './compute-portal-content'
import { ProductPortal } from './product-portal'

import './market-layout.css'
import './compute-portal.css'

export function ComputeLanding(props: { product: ProductDefinition }) {
  const { t } = useTranslation(COMPUTE_PORTAL_NS)

  return (
    <ProductPortal product={props.product} fullBleed noWash>
      <div className='compute-portal'>
        <section
          className='compute-portal-hero'
          aria-labelledby='compute-portal-title'
        >
          <div className='product-market-width compute-portal-hero-grid'>
            <div className='compute-portal-hero-copy'>
              <h1 id='compute-portal-title' className='heading-1'>
                {t('Compute market')}
              </h1>
              <p className='title-1'>
                {t(
                  'Choose GPU, NPU and MLU resources around your model, workload and runtime.'
                )}
              </p>
              <ComputeCatalogLink />
              <div className='compute-portal-proof'>
                <p className='caption-2'>
                  <span>
                    {t('{{count}} resource configurations', {
                      count: COMPUTE_ACCELERATORS.length,
                    })}
                  </span>
                  <span
                    aria-hidden='true'
                    className='compute-portal-proof-dot'
                  />
                  <span>GPU / NPU / MLU</span>
                </p>
                <p className='caption-2'>
                  {t('Final pricing and availability are confirmed offline.')}
                </p>
              </div>
            </div>
            <figure className='compute-portal-hero-media'>
              <img
                src='/visuals/compute-market-instrument.webp'
                alt={t('Accelerator hardware illustration')}
                width={1536}
                height={1024}
                fetchPriority='high'
                decoding='async'
              />
            </figure>
          </div>
        </section>

        <ComputeWorkloads />
        <ComputeTagline />

        <section
          id='compute-selection-guide'
          className='compute-portal-section compute-portal-selection'
          aria-labelledby='compute-portal-selection-title'
        >
          <div className='product-market-width compute-portal-editorial'>
            <h2 id='compute-portal-selection-title' className='heading-2'>
              {t('What to check before choosing')}
            </h2>
            <dl className='compute-portal-criteria'>
              {PORTAL_CRITERIA.map((criterion) => (
                <div key={criterion.title}>
                  <dt className='title-1'>{t(criterion.title)}</dt>
                  <dd className='body-3'>{t(criterion.body)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section
          id='compute-portal-delivery'
          className='product-market-width compute-portal-section'
          aria-labelledby='compute-portal-delivery-title'
        >
          <h2 id='compute-portal-delivery-title' className='heading-2'>
            {t('From specification to delivery')}
          </h2>
          <ol className='compute-portal-steps'>
            {PORTAL_STEPS.map((step, index) => (
              <li key={step.title}>
                <span
                  className='caption-2 compute-portal-step-number'
                  aria-hidden='true'
                >
                  {String(index + 1).padStart(2, '0')}
                </span>
                <h3 className='title-1'>{t(step.title)}</h3>
                <p className='body-3'>{t(step.body)}</p>
              </li>
            ))}
          </ol>
        </section>

        <section
          id='compute-portal-questions'
          className='compute-portal-section compute-portal-questions'
          aria-labelledby='compute-portal-questions-title'
        >
          <div className='product-market-width compute-portal-editorial'>
            <h2 id='compute-portal-questions-title' className='heading-2'>
              {t('Common questions')}
            </h2>
            <Accordion className='compute-portal-faq'>
              {PORTAL_FAQS.map((faq) => (
                <AccordionItem
                  key={faq.question}
                  value={faq.question}
                  className='compute-portal-faq-item'
                >
                  <AccordionTrigger className='title-1 compute-portal-faq-trigger'>
                    {t(faq.question)}
                  </AccordionTrigger>
                  <AccordionContent className='compute-portal-faq-content body-3'>
                    {t(faq.answer)}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </section>

        <section
          className='product-market-width compute-portal-section compute-portal-final'
          aria-labelledby='compute-portal-final-title'
        >
          <h2 id='compute-portal-final-title' className='heading-2'>
            {t('Find the configuration you need')}
          </h2>
          <p className='body-3'>
            {t(
              'Open the directory to review individual boards, performance notes and deployment references.'
            )}
          </p>
          <ComputeCatalogLink />
        </section>
      </div>
    </ProductPortal>
  )
}

function ComputeCatalogLink() {
  const { t } = useTranslation(COMPUTE_PORTAL_NS)

  return (
    <Link
      to='/compute-market'
      className={cn(
        buttonVariants({ size: 'lg' }),
        'compute-portal-cta button-md'
      )}
    >
      {t('Explore compute resources')}
      <ArrowRight aria-hidden='true' className='size-4' />
    </Link>
  )
}

function ComputeWorkloads() {
  const { t } = useTranslation(COMPUTE_PORTAL_NS)

  return (
    <section
      id='compute-portal-workloads'
      className='product-market-width compute-portal-section'
      aria-labelledby='compute-portal-workloads-title'
    >
      <div className='compute-portal-lead'>
        <h2 id='compute-portal-workloads-title' className='heading-2'>
          {t('Choose by workload')}
        </h2>
        <p className='body-3'>
          {t(
            'Start with the result you need. Then check the resources and metrics that affect it.'
          )}
        </p>
      </div>
      <Tabs defaultValue='inference' className='compute-portal-workloads'>
        <TabsList
          variant='line'
          className='compute-portal-tabs'
          aria-label={t('Workload categories')}
        >
          {PORTAL_WORKLOADS.map((workload) => (
            <TabsTrigger
              key={workload.id}
              value={workload.id}
              className='title-3'
            >
              {t(workload.label)}
            </TabsTrigger>
          ))}
        </TabsList>
        {PORTAL_WORKLOADS.map((workload) => (
          <TabsContent
            key={workload.id}
            value={workload.id}
            className='compute-portal-workload-panel'
          >
            <div className='compute-portal-workload-copy'>
              <h3 className='heading-3'>{t(workload.title)}</h3>
              <p className='body-3'>{t(workload.description)}</p>
              <p className='body-1 compute-portal-workload-metric'>
                {t(workload.metric)}
              </p>
            </div>
            <div className='compute-portal-reference'>
              <h4 className='title-3'>{t('Specifications to review')}</h4>
              <ul>
                {workload.resources.map((resource) => (
                  <ComputeResourceLink key={resource} id={resource} />
                ))}
              </ul>
            </div>
          </TabsContent>
        ))}
      </Tabs>
    </section>
  )
}

function ComputeResourceLink(props: { id: ComputeProfileId }) {
  const { t } = useTranslation(COMPUTE_PORTAL_NS)
  const accelerator = COMPUTE_ACCELERATORS.find((item) => item.id === props.id)
  if (!accelerator) return null
  const profile = COMPUTE_PROFILES[props.id]

  return (
    <li>
      <Link
        to='/compute-market'
        search={{ accelerator: accelerator.id }}
        aria-label={t('View specifications for {{name}}', {
          name: accelerator.name,
        })}
        className='compute-portal-resource'
      >
        <span className='compute-portal-resource-body'>
          <span className='title-3'>{accelerator.name}</span>
          {accelerator.memory && (
            <span className='caption-2 compute-portal-resource-memory'>
              {accelerator.memory} GB
              {profile.memoryType ? ` · ${profile.memoryType}` : ''}
            </span>
          )}
        </span>
        <ArrowRight aria-hidden='true' className='size-4' />
      </Link>
    </li>
  )
}

function ComputeTagline() {
  const { t, i18n } = useTranslation(COMPUTE_PORTAL_NS)
  const container = useRef<HTMLHeadingElement>(null)
  const lines = [t('Start with the workload.'), t('Match the hardware to it.')]
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const segmenter =
    typeof Intl.Segmenter === 'function'
      ? new Intl.Segmenter(locale, { granularity: 'word' })
      : undefined
  let sequence = 0

  useEffect(() => {
    const heading = container.current
    if (
      !heading ||
      !('IntersectionObserver' in window) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return
    }

    heading.setAttribute('data-reveal', '')
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return
        heading.setAttribute('data-visible', '')
        observer.disconnect()
      },
      { rootMargin: '0px 0px -14% 0px', threshold: 0.25 }
    )
    observer.observe(heading)

    return () => {
      observer.disconnect()
      heading.removeAttribute('data-reveal')
      heading.removeAttribute('data-visible')
    }
  }, [])

  return (
    <section
      className='compute-portal-tagline'
      aria-labelledby='compute-portal-tagline-title'
    >
      <div className='product-market-width compute-portal-tagline-layout'>
        <h2
          ref={container}
          id='compute-portal-tagline-title'
          className='heading-1'
          aria-label={lines.join(' ')}
        >
          {lines.map((line) => (
            <span
              key={line}
              className='compute-portal-tagline-line'
              aria-hidden='true'
            >
              {(segmenter
                ? Array.from(segmenter.segment(line), ({ segment }) => segment)
                : line.split(/(\s+)/)
              ).map((word) => {
                if (!word.trim()) return word
                const index = sequence++
                return (
                  <span
                    key={index}
                    className='compute-portal-tagline-word'
                    style={{ '--compute-word': index } as CSSProperties}
                  >
                    {word}
                  </span>
                )
              })}
            </span>
          ))}
        </h2>
        <img
          className='compute-portal-tagline-art'
          src='/visuals/compute-workload-flow.webp'
          alt=''
          width={1200}
          height={490}
          loading='lazy'
          decoding='async'
        />
      </div>
    </section>
  )
}
