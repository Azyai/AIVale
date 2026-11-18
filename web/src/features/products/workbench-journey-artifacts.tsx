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
import { ArrowUpRight, BookOpen, Search } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import type { JourneyExample } from './workbench-journey-data'

export function JourneyArtifacts(props: {
  example: JourneyExample
  step: number
  progress: number
}) {
  const { t } = useTranslation()
  const sources = props.example.sources.filter(
    (source, index) =>
      source.atStep < props.step ||
      (source.atStep === props.step && props.progress >= 0.2 + index * 0.2)
  )
  const query = [...(props.example.searches ?? [])]
    .reverse()
    .find((search) => search.atStep <= props.step)
  const sourcesRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (sourcesRef.current) {
      sourcesRef.current.scrollTop = sourcesRef.current.scrollHeight
    }
  }, [sources.length, props.example.id])
  return (
    <aside className='journey-artifacts journey-research'>
      <div className='journey-pane-heading'>
        <h3>
          <BookOpen aria-hidden='true' />
          {t('Sources read')}
        </h3>
      </div>
      {query && (
        <div className='journey-search-query'>
          <span>
            <Search aria-hidden='true' />
            {t('Search query')}
          </span>
          <p>{t(query.queryKey)}</p>
        </div>
      )}
      <section
        ref={sourcesRef}
        className='journey-sources'
        aria-label={t('Sources read')}
        tabIndex={0}
      >
        {sources.length ? (
          <ol>
            {sources.map((source) => (
              <li key={source.url}>
                <p className='journey-source-publisher'>{source.publisher}</p>
                <a href={source.url} target='_blank' rel='noopener noreferrer'>
                  {source.title}
                  <ArrowUpRight aria-hidden='true' />
                </a>
                <p>{t(source.noteKey)}</p>
              </li>
            ))}
          </ol>
        ) : (
          <div className='journey-sources-pending'>
            <Search aria-hidden='true' />
            <p>
              {t(
                'The research Agent will collect sources and explain what each one supports.'
              )}
            </p>
          </div>
        )}
      </section>
    </aside>
  )
}
