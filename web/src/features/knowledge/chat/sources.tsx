import { ChevronDown, FileText } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { KnowledgeChunk } from '../schemas'

export function KnowledgeChatSources(props: { sources: KnowledgeChunk[] }) {
  const { t } = useTranslation()
  if (!props.sources.length) return null
  return (
    <details className='knowledge-chat-sources'>
      <summary>
        <FileText aria-hidden='true' />
        <span>{t('Sources for this answer')}</span>
        <span className='knowledge-chat-source-count'>
          {props.sources.length}
        </span>
        <ChevronDown
          className='knowledge-chat-source-chevron'
          aria-hidden='true'
        />
      </summary>
      <ol className='knowledge-chat-source-list'>
        {props.sources.map((source, index) => (
          <li key={source.id}>
            <details>
              <summary>
                <span className='knowledge-chat-citation'>[{index + 1}]</span>{' '}
                <span>
                  {source.document_name}
                  <small>
                    #{source.ordinal}
                    {source.heading && ` · ${source.heading}`}
                  </small>
                </span>
              </summary>
              <p className='knowledge-chat-source-text [overflow-wrap:anywhere] whitespace-pre-wrap'>
                {source.parent_content || source.content}
              </p>
            </details>
          </li>
        ))}
      </ol>
    </details>
  )
}
