import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import type { KnowledgeChunk } from './schemas'

export function ChunkList(props: {
  chunks: KnowledgeChunk[]
  showSource?: boolean
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const [page, setPage] = useState(0)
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
          >
            <div className='knowledge-chunk-meta'>
              <strong>
                {t('Chunk {{number}}', {
                  number: formatNumber(chunk.ordinal, locale),
                })}
              </strong>
              {props.showSource && (
                <span className='break-all'>{chunk.document_name}</span>
              )}
              <span>
                {t('{{count}} characters', { count: chunk.character_count })}
              </span>
              {chunk.score !== undefined && (
                <span>
                  {t('Relevance score')}: {formatNumber(chunk.score, locale)}
                </span>
              )}
            </div>
            {chunk.heading && <h4>{chunk.heading}</h4>}
            <p className='knowledge-chunk-text'>{chunk.content}</p>
            {chunk.parent_content && (
              <details className='knowledge-parent'>
                <summary>{t('Show parent context')}</summary>
                <p className='knowledge-chunk-text'>{chunk.parent_content}</p>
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
