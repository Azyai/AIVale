import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import type { KnowledgeChunk } from './schemas'

export function ChunkList(props: {
  chunks: KnowledgeChunk[]
  showSource?: boolean
  knowledgeNames?: ReadonlyMap<string, string>
  highlightedId?: string
  onOpenSource?: (chunk: KnowledgeChunk) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const scoreFormat = new Intl.NumberFormat(locale, {
    maximumSignificantDigits: 17,
    useGrouping: false,
  })
  const [page, setPage] = useState(() =>
    Math.floor(
      Math.max(
        0,
        props.chunks.findIndex((chunk) => chunk.id === props.highlightedId)
      ) / 10
    )
  )
  const highlight = useRef<HTMLElement>(null)
  useEffect(() => {
    highlight.current?.scrollIntoView?.({ block: 'nearest' })
  }, [props.highlightedId])
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(props.chunks.length / 10) - 1)
  )
  return (
    <div className='knowledge-chunks'>
      {props.chunks
        .slice(currentPage * 10, currentPage * 10 + 10)
        .map((chunk, index) => (
          <article
            className='knowledge-chunk'
            key={chunk.id || `${chunk.ordinal}-${index}`}
            ref={chunk.id === props.highlightedId ? highlight : undefined}
          >
            <div className='knowledge-chunk-meta'>
              {props.showSource && (
                <strong>
                  {t('Result {{number}}', {
                    number: formatNumber(currentPage * 10 + index + 1, locale),
                  })}
                </strong>
              )}
              {props.knowledgeNames?.has(chunk.knowledge_base_id) && (
                <span className='[overflow-wrap:anywhere]'>
                  {props.knowledgeNames.get(chunk.knowledge_base_id)}
                </span>
              )}
              {props.showSource &&
                (props.onOpenSource && chunk.document_id ? (
                  <Button
                    variant='link'
                    className='h-auto max-w-full p-0 text-start break-all whitespace-normal'
                    onClick={() => props.onOpenSource?.(chunk)}
                  >
                    {chunk.document_name}
                  </Button>
                ) : (
                  <span className='break-all'>{chunk.document_name}</span>
                ))}
              <span>
                {t('Chunk {{number}}', {
                  number: formatNumber(chunk.ordinal, locale),
                })}
              </span>
              {chunk.id === props.highlightedId && (
                <strong>{t('Matched passage')}</strong>
              )}
              <span>
                {t('{{count}} characters', { count: chunk.character_count })}
              </span>
            </div>
            {chunk.heading && <h4>{chunk.heading}</h4>}
            <p className='knowledge-chunk-text'>{chunk.content}</p>
            {chunk.parent_content && (
              <details
                className='knowledge-parent'
                open={chunk.id === props.highlightedId}
              >
                <summary>{t('Show parent context')}</summary>
                <p className='knowledge-chunk-text'>{chunk.parent_content}</p>
              </details>
            )}
            {props.showSource && chunk.score !== undefined && (
              <details className='knowledge-search-options mt-2'>
                <summary>{t('Retrieval details')}</summary>
                <dl className='flex flex-wrap gap-2'>
                  <dt>{t('Ranking score')}</dt>
                  <dd className='break-all tabular-nums'>
                    {scoreFormat.format(chunk.score)}
                  </dd>
                </dl>
              </details>
            )}
          </article>
        ))}
      {props.chunks.length > 10 && (
        <nav
          className='flex flex-wrap items-center justify-between gap-2 pt-3'
          aria-label={t('Chunk pages')}
        >
          <Button
            variant='outline'
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            {t('Previous')}
          </Button>
          <span className='text-muted-foreground text-sm'>
            {t('Page {{page}} of {{pages}}', {
              page: currentPage + 1,
              pages: Math.ceil(props.chunks.length / 10),
            })}
          </span>
          <Button
            variant='outline'
            disabled={(currentPage + 1) * 10 >= props.chunks.length}
            onClick={() => setPage(currentPage + 1)}
          >
            {t('Next')}
          </Button>
        </nav>
      )}
    </div>
  )
}
