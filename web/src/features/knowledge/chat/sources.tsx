import { ChevronDown, FileText } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

import type { KnowledgeScope } from '../queries'
import type { KnowledgeChunk } from '../schemas'
import { SourceReader } from '../source-reader'

export function KnowledgeChatSources(props: {
  sources: KnowledgeChunk[]
  scope: KnowledgeScope
  knowledgeId: string
  searchOnly?: boolean
}) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<KnowledgeChunk>()
  if (!props.sources.length) return null
  return (
    <details className='knowledge-chat-sources' open={props.searchOnly}>
      <summary>
        <FileText aria-hidden='true' />
        <span>
          {props.searchOnly
            ? t('Matching passages')
            : t('Sources for this answer')}
        </span>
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
            <details open={props.searchOnly && index === 0}>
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
              {source.document_id && (
                <Button
                  variant='link'
                  className='px-0'
                  onClick={() => setSelected(source)}
                >
                  {t('Open source document')}
                </Button>
              )}
            </details>
          </li>
        ))}
      </ol>
      {selected && (
        <SourceReader
          scope={props.scope}
          knowledgeId={props.knowledgeId}
          source={selected}
          onClose={() => setSelected(undefined)}
        />
      )}
    </details>
  )
}
