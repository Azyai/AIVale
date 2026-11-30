import { useEffect, useRef, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'

import { toIntlLocale } from '@/i18n/languages'

import {
  GUIDE_CASES,
  GUIDE_CRITERIA,
  GUIDE_FAQ,
  GUIDE_ROLLOUT,
  SELECTION_GUIDE_NS,
} from './selection-guide-content'

import './selection-guide.css'

const library = '/products/model-library'
const catalog = `${library}/catalog`

const contents = [
  { id: 'model-guide-cases', label: 'Use cases' },
  { id: 'model-guide-criteria', label: 'Selection criteria' },
  { id: 'model-guide-rollout', label: 'Rollout and validation' },
  { id: 'model-guide-faq', label: 'Common questions' },
] as const

const domainLinks = {
  medical: 'Browse healthcare models',
  finance: 'Browse finance models',
  legal: 'Browse legal models',
} as const

function GuideHero() {
  const { t } = useTranslation(SELECTION_GUIDE_NS)

  return (
    <header className='model-guide-width model-guide-hero'>
      <nav aria-label={t('Model Library')} className='model-guide-breadcrumb'>
        <ol>
          <li>
            <a href={library}>{t('Model Library')}</a>
          </li>
          <li aria-current='page'>{t('Model selection guide')}</li>
        </ol>
      </nav>
      <div className='model-guide-hero-layout'>
        <div className='model-guide-hero-copy'>
          <h1 className='heading-1'>{t('Model selection guide')}</h1>
          <p className='title-1'>
            {t('Turn a real task into a model decision.')}
          </p>
          <p className='body-3'>
            {t(
              'Start with a representative input. Define the result your team can use, then set the checks it must pass.'
            )}
          </p>
          <a href='#model-guide-cases' className='model-guide-action button-md'>
            {t('Explore the cases')}
            <span className='model-guide-arrow' aria-hidden='true' />
          </a>
        </div>
        <dl className='model-guide-flow'>
          <div>
            <dt className='caption-3'>{t('Example input')}</dt>
            <dd className='title-2'>{t('Research abstracts')}</dd>
          </div>
          <div>
            <dt className='caption-3'>{t('Expected output')}</dt>
            <dd className='title-2'>{t('Population and methods')}</dd>
          </div>
          <div>
            <dt className='caption-3'>{t('Acceptance check')}</dt>
            <dd className='title-2'>{t('Traceable to the source')}</dd>
          </div>
        </dl>
      </div>
    </header>
  )
}

function GuideCases() {
  const { t } = useTranslation(SELECTION_GUIDE_NS)

  return (
    <section
      id='model-guide-cases'
      aria-labelledby='model-guide-cases-heading'
      className='model-guide-width model-guide-section'
      tabIndex={-1}
    >
      <header className='model-guide-section-intro'>
        <h2 className='heading-2' id='model-guide-cases-heading'>
          {t('What each model needs to deliver')}
        </h2>
        <p className='body-3'>
          {t(
            'Use these cases as input and output contracts. Adapt the checks to your own workflow before choosing a checkpoint.'
          )}
        </p>
      </header>
      <div className='model-guide-casebook'>
        <nav aria-label={t('Jump to a case')} className='model-guide-case-nav'>
          <p className='caption-3'>{t('Jump to a case')}</p>
          <ul>
            {GUIDE_CASES.map((item) => (
              <li key={item.id}>
                <a className='title-4' href={`#model-guide-case-${item.id}`}>
                  {t(item.name.en)}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className='model-guide-cases'>
          {GUIDE_CASES.map((item) => (
            <article
              className='model-guide-case'
              id={`model-guide-case-${item.id}`}
              key={item.id}
              aria-labelledby={`model-guide-case-heading-${item.id}`}
              tabIndex={-1}
            >
              <header>
                <h3
                  className='heading-4'
                  id={`model-guide-case-heading-${item.id}`}
                >
                  {t(item.name.en)}
                </h3>
                <p className='body-6'>{t(item.capability)}</p>
              </header>
              <dl>
                <div className='model-guide-case-task'>
                  <dt className='caption-3'>{t('Task')}</dt>
                  <dd className='body-3'>{t(item.task.en)}</dd>
                </div>
                <div className='model-guide-case-input'>
                  <dt className='caption-3'>{t('Example input')}</dt>
                  <dd className='body-6'>{t(item.input.en)}</dd>
                </div>
                <div className='model-guide-case-output'>
                  <dt className='caption-3'>{t('Expected output')}</dt>
                  <dd className='body-6'>{t(item.output.en)}</dd>
                </div>
                <div className='model-guide-case-acceptance'>
                  <dt className='caption-3'>{t('Acceptance check')}</dt>
                  <dd className='body-3'>{t(item.acceptance.en)}</dd>
                </div>
              </dl>
              {item.domain && (
                <a
                  className='model-guide-domain-link button-sm'
                  href={`${catalog}?domain=${item.domain}`}
                >
                  {t(domainLinks[item.domain])}
                  <span className='model-guide-arrow' aria-hidden='true' />
                </a>
              )}
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

function GuideStatement() {
  const { t, i18n } = useTranslation(SELECTION_GUIDE_NS)
  const statement = useRef<HTMLParagraphElement>(null)
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const lines = [t('Make the output useful.'), t('Make the result verifiable.')]
  const segmenter =
    typeof Intl.Segmenter === 'function'
      ? new Intl.Segmenter(locale, { granularity: 'word' })
      : undefined

  useEffect(() => {
    const node = statement.current
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (!node || motion.matches || !('IntersectionObserver' in window)) return

    node.dataset.motion = 'on'
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          entry.target.setAttribute('data-revealed', 'true')
          observer.unobserve(entry.target)
        }
      },
      { rootMargin: '0px 0px -8% 0px' }
    )

    const targets = node.querySelectorAll('[data-word]')
    targets.forEach((word) => observer.observe(word))
    return () => {
      observer.disconnect()
      delete node.dataset.motion
      targets.forEach((word) => word.removeAttribute('data-revealed'))
    }
  }, [locale])

  return (
    <div className='model-guide-statement'>
      <p className='heading-2' ref={statement}>
        <span className='sr-only'>{lines.join(' ')}</span>
        {lines.map((line) => (
          <span
            className='model-guide-statement-line'
            key={line}
            aria-hidden='true'
          >
            {(segmenter
              ? [...segmenter.segment(line)]
              : [{ index: 0, segment: line }]
            ).map((word, index) => (
              <span
                key={word.index}
                data-word={word.segment.trim() ? '' : undefined}
                style={{ '--guide-word-index': index } as CSSProperties}
              >
                {word.segment}
              </span>
            ))}
          </span>
        ))}
      </p>
    </div>
  )
}

export function ModelSelectionGuide() {
  const { t } = useTranslation(SELECTION_GUIDE_NS)

  return (
    <div className='model-guide'>
      <GuideHero />
      <nav
        className='model-guide-width model-guide-contents'
        aria-label={t('Guide sections')}
      >
        <ul>
          {contents.map((section) => (
            <li key={section.id}>
              <a className='title-4' href={`#${section.id}`}>
                {t(section.label)}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <GuideCases />
      <GuideStatement />

      <section
        id='model-guide-criteria'
        aria-labelledby='model-guide-criteria-title'
        className='model-guide-width model-guide-section'
        tabIndex={-1}
      >
        <h2 className='heading-2' id='model-guide-criteria-title'>
          {t('Six checks before you pick a checkpoint')}
        </h2>
        <dl className='model-guide-criteria'>
          {GUIDE_CRITERIA.map((item) => (
            <div key={item.title.en}>
              <dt className='title-2'>{t(item.title.en)}</dt>
              <dd className='body-3'>{t(item.body.en)}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section
        id='model-guide-rollout'
        aria-labelledby='model-guide-rollout-title'
        className='model-guide-width model-guide-section model-guide-rollout'
        tabIndex={-1}
      >
        <h2 className='heading-2' id='model-guide-rollout-title'>
          {t('Move from evaluation to rollout')}
        </h2>
        <ol>
          {GUIDE_ROLLOUT.map((item) => (
            <li key={item.title.en}>
              <h3 className='title-1'>{t(item.title.en)}</h3>
              <p className='body-3'>{t(item.body.en)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section
        id='model-guide-faq'
        aria-labelledby='model-guide-faq-title'
        className='model-guide-width model-guide-section model-guide-faq'
        tabIndex={-1}
      >
        <h2 className='heading-2' id='model-guide-faq-title'>
          {t('Common questions')}
        </h2>
        <div>
          {GUIDE_FAQ.map((item) => (
            <details key={item.title.en}>
              <summary className='title-2'>
                {t(item.title.en)}
                <span aria-hidden='true' />
              </summary>
              <p className='body-3'>{t(item.body.en)}</p>
            </details>
          ))}
        </div>
      </section>

      <footer className='model-guide-width model-guide-finish'>
        <div>
          <h2 className='heading-3'>{t('Ready to narrow your shortlist?')}</h2>
          <p className='body-3'>
            {t(
              'Filter by task, industry and publisher. Open a model card to verify its documented limits and runtime.'
            )}
          </p>
        </div>
        <a className='model-guide-action button-md' href={catalog}>
          {t('Open model catalog')}
          <span className='model-guide-arrow' aria-hidden='true' />
        </a>
      </footer>
    </div>
  )
}
