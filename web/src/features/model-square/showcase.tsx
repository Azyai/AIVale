import { Link } from '@tanstack/react-router'
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react'
import { useTranslation } from 'react-i18next'

import { toIntlLocale } from '@/i18n/languages'

import { MODEL_SQUARE_NS } from './copy'
import {
  overviewChapters,
  overviewQuestions,
  overviewSteps,
} from './showcase-copy'
import { ShowcaseDepthArtwork } from './showcase-depth'
import { useShowcaseDepth } from './use-showcase-depth'

import '@/features/products/market-layout.css'
import './showcase.css'

const immersiveMedia =
  '(min-width: 58rem) and (min-height: 34rem) and (prefers-reduced-motion: no-preference)'

function useShowcaseReveals(
  container: RefObject<HTMLDivElement | null>,
  language: string
) {
  useEffect(() => {
    const root = container.current
    if (!root || !('IntersectionObserver' in window)) return

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          entry.target.setAttribute('data-revealed', '')
          observer.unobserve(entry.target)
        }
      },
      { threshold: 0.22 }
    )

    root.setAttribute('data-scroll-reveal', '')
    root
      .querySelectorAll('[data-reveal], [data-reveal-word]')
      .forEach((element) => {
        if (!element.hasAttribute('data-revealed')) observer.observe(element)
      })

    return () => observer.disconnect()
  }, [container, language])
}

function CatalogAction() {
  const { t } = useTranslation(MODEL_SQUARE_NS)
  return (
    <Link
      to='/products/model-library/catalog'
      className='model-showcase-action button-md'
    >
      {t('Browse the model catalog')}
      <span aria-hidden='true' className='model-showcase-arrow' />
    </Link>
  )
}

function CodeArtwork() {
  const script = [
    'def find_failures(records):',
    '    return [',
    '        row for row in records',
    '        if row["status"] == "failed"',
    '    ]',
  ]

  return (
    <div className='model-showcase-code' aria-hidden='true'>
      <div className='caption-2'>check_logs.py</div>
      <pre>
        <code>
          {script.map((line, index) => (
            <span
              key={line}
              style={{ '--reveal-index': index } as CSSProperties}
            >
              <b>{index + 1}</b>
              {line}
            </span>
          ))}
        </code>
      </pre>
    </div>
  )
}

type Chapter = (typeof overviewChapters)[number]

function ChapterArtwork({ chapter }: { chapter: Chapter }) {
  const { t } = useTranslation(MODEL_SQUARE_NS)
  if (!('image' in chapter)) return <CodeArtwork />
  if (chapter.id === 'document') {
    return (
      <ShowcaseDepthArtwork
        scene='documents'
        poster={chapter.image}
        alt={t(chapter.alt)}
      />
    )
  }

  return (
    <img
      src={chapter.image}
      alt={t(chapter.alt)}
      loading='lazy'
      decoding='async'
      width={1200}
      height={800}
    />
  )
}

function CapabilityStory() {
  const { t } = useTranslation(MODEL_SQUARE_NS)
  const track = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState<Chapter['id']>('code')
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    const element = track.current
    if (!element || !('IntersectionObserver' in window)) return
    const chapters = [
      ...element.querySelectorAll<HTMLElement>('[data-chapter]'),
    ]
    const media = window.matchMedia(immersiveMedia)
    let observer: IntersectionObserver | undefined

    function connect() {
      observer?.disconnect()
      if (!media.matches) return
      const top = Math.round(window.innerHeight * 0.54)
      const bottom = Math.max(0, window.innerHeight - top - 1)
      observer = new IntersectionObserver(
        (entries) => {
          const current = entries.find((entry) => entry.isIntersecting)
          if (!current) return
          const chapter =
            overviewChapters[chapters.indexOf(current.target as HTMLElement)]
          if (!chapter) return
          setActive(chapter.id)
          setPlaying(true)
        },
        { rootMargin: `-${top}px 0px -${bottom}px 0px` }
      )
      chapters.forEach((chapter) => observer?.observe(chapter))
    }

    connect()
    media.addEventListener('change', connect)
    window.addEventListener('resize', connect)
    return () => {
      observer?.disconnect()
      media.removeEventListener('change', connect)
      window.removeEventListener('resize', connect)
    }
  }, [])

  return (
    <section
      className='model-showcase-story model-square-width'
      id='model-library-story'
      aria-labelledby='model-library-capabilities'
    >
      <div className='model-showcase-section-lead' data-reveal>
        <h2 id='model-library-capabilities' className='heading-2'>
          {t('From input to useful output')}
        </h2>
        <p className='body-3'>
          {t(
            'Start with what arrives on your desk, then decide what a useful result should look like.'
          )}
        </p>
      </div>
      <div className='model-showcase-track' ref={track}>
        <div className='model-showcase-stage' aria-hidden='true'>
          <div
            className='model-showcase-stage-frame'
            data-active={active}
            data-playing={playing}
          >
            {overviewChapters.map((chapter) => (
              <div
                key={chapter.id}
                className='model-showcase-visual'
                data-visual={chapter.id}
                data-current={chapter.id === active}
              >
                <ChapterArtwork chapter={chapter} />
              </div>
            ))}
            <div className='model-showcase-progress'>
              {overviewChapters.map((chapter) => (
                <i key={chapter.id} data-current={active === chapter.id} />
              ))}
            </div>
          </div>
        </div>
        <div className='model-showcase-chapters'>
          {overviewChapters.map((chapter) => (
            <section
              key={chapter.id}
              className='model-showcase-chapter'
              data-chapter={chapter.id}
              aria-labelledby={`model-library-chapter-${chapter.id}`}
            >
              <div
                className='model-showcase-inline-visual'
                data-visual={chapter.id}
              >
                <ChapterArtwork chapter={chapter} />
              </div>
              <div className='model-showcase-chapter-copy' data-reveal>
                <h3
                  id={`model-library-chapter-${chapter.id}`}
                  className='heading-2'
                >
                  {t(chapter.title)}
                </h3>
                <p className='body-3'>{t(chapter.description)}</p>
                <dl>
                  <div>
                    <dt className='caption-2'>{t('Typical input')}</dt>
                    <dd className='body-4'>{t(chapter.input)}</dd>
                  </div>
                  <div>
                    <dt className='caption-2'>{t('Useful output')}</dt>
                    <dd className='body-4'>{t(chapter.output)}</dd>
                  </div>
                </dl>
              </div>
            </section>
          ))}
        </div>
      </div>
    </section>
  )
}

function TaglineReveal() {
  const { t, i18n } = useTranslation(MODEL_SQUARE_NS)
  const lines = [t('Start with the job.'), t('Judge by the result.')]
  const locale = toIntlLocale(i18n.resolvedLanguage ?? i18n.language)
  const segmenter =
    typeof Intl.Segmenter === 'function'
      ? new Intl.Segmenter(String(locale), { granularity: 'word' })
      : undefined
  let index = 0

  return (
    <section
      className='model-showcase-tagline'
      aria-labelledby='model-library-tagline'
    >
      <div className='model-square-width model-showcase-tagline-layout'>
        <h2
          id='model-library-tagline'
          className='heading-1'
          aria-label={lines.join(' ')}
        >
          {lines.map((line) => (
            <span
              className='model-showcase-tagline-line'
              key={line}
              aria-hidden='true'
            >
              {(segmenter
                ? [...segmenter.segment(line)].map(({ segment }) => segment)
                : line.split(/(\s+)/)
              ).map((word) => {
                if (!word.trim()) return word
                const position = index++
                return (
                  <span
                    key={position}
                    data-reveal-word
                    style={{ '--reveal-index': position } as CSSProperties}
                  >
                    {word}
                  </span>
                )
              })}
            </span>
          ))}
        </h2>
        <img
          className='model-showcase-tagline-art'
          src='/visuals/model-library-verification.webp'
          alt=''
          width={1200}
          height={600}
          loading='lazy'
          decoding='async'
        />
      </div>
    </section>
  )
}

export function ModelLibraryShowcase() {
  const { t, i18n } = useTranslation(MODEL_SQUARE_NS)
  const root = useRef<HTMLDivElement>(null)
  useShowcaseReveals(root, i18n.resolvedLanguage ?? i18n.language)
  useShowcaseDepth(root)

  return (
    <div className='model-showcase' ref={root}>
      <section
        className='model-showcase-hero'
        aria-labelledby='model-library-title'
      >
        <div className='model-showcase-hero-inner model-square-width'>
          <div className='model-showcase-intro'>
            <h1 id='model-library-title' className='heading-1'>
              {t('Model Library')}
            </h1>
            <p className='title-1'>
              {t(
                'Find the right capability for real work, from reading a document to preparing a deployment.'
              )}
            </p>
            <CatalogAction />
            <p className='caption-2'>
              {t(
                'Published specifications, weight terms and deployment references in one place.'
              )}
            </p>
          </div>
          <ShowcaseDepthArtwork
            scene='instrument'
            className='model-showcase-hero-image'
            poster='/visuals/model-library-instrument.webp'
            alt={t(
              'An exploded optical instrument with layers of glass, copper and machined metal'
            )}
          />
        </div>
      </section>

      <CapabilityStory />
      <TaglineReveal />

      <section
        className='model-showcase-method model-square-width'
        aria-labelledby='model-library-method'
      >
        <div data-reveal>
          <h2 id='model-library-method' className='heading-2'>
            {t('A clear path to selection')}
          </h2>
          <p className='body-3'>
            {t(
              'Give engineers, product teams and researchers the same checklist for choosing and validating a capability.'
            )}
          </p>
          <Link
            to='/products/model-library/guide'
            className='model-showcase-secondary button-md'
          >
            {t('Read the selection guide')}
            <span aria-hidden='true' className='model-showcase-arrow' />
          </Link>
        </div>
        <ol className='model-showcase-steps'>
          {overviewSteps.map((step, position) => (
            <li key={step.title} data-reveal>
              <span className='caption-2' aria-hidden='true'>
                {String(position + 1).padStart(2, '0')}
              </span>
              <div>
                <h3 className='heading-5'>{t(step.title)}</h3>
                <p className='body-3'>{t(step.description)}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section
        className='model-showcase-faq'
        aria-labelledby='model-library-faq'
      >
        <div className='model-square-width model-showcase-faq-layout'>
          <div data-reveal>
            <h2 id='model-library-faq' className='heading-2'>
              {t('Before you choose')}
            </h2>
          </div>
          <div className='model-showcase-questions' data-reveal>
            {overviewQuestions.map(({ question, answer }) => (
              <details key={question}>
                <summary className='title-1'>{t(question)}</summary>
                <p className='body-3'>{t(answer)}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section
        className='model-showcase-close model-square-width'
        aria-labelledby='model-library-close'
      >
        <h2 id='model-library-close' className='heading-2'>
          {t('Bring your task to the library')}
        </h2>
        <CatalogAction />
      </section>
    </div>
  )
}
