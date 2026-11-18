import { Check, ChevronDown, ChevronUp, CircleAlert } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

import type { WorkflowGraph } from './api'
import type { GraphIssue } from './graph-checks'

export function GraphReadiness(props: {
  graph: WorkflowGraph
  issues: GraphIssue[]
  onSelect: (id: string) => void
}) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  return (
    <section className='workflow-readiness' aria-label={t('Workflow check')}>
      <div className='workflow-readiness-heading'>
        {props.issues.length ? (
          <CircleAlert size={16} aria-hidden='true' />
        ) : (
          <Check size={16} aria-hidden='true' />
        )}
        <span>
          {props.issues.length
            ? t('{{count}} items to complete before publishing', {
                count: props.issues.length,
              })
            : t('Connections are ready')}
        </span>
        {props.issues.length > 0 && (
          <Button
            variant='ghost'
            size='sm'
            aria-expanded={expanded}
            aria-controls='workflow-check-items'
            onClick={() => setExpanded(!expanded)}
          >
            {t(expanded ? 'Hide details' : 'Show details')}
            {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </Button>
        )}
      </div>
      {expanded && props.issues.length > 0 && (
        <div id='workflow-check-items' className='workflow-check-items'>
          <p>
            {t(
              'You can save an unfinished draft. Select an item to configure its node.'
            )}
          </p>
          {props.issues.map((issue) => (
            <div key={`${issue.nodeId}:${issue.message}`}>
              {issue.nodeId ? (
                <Button
                  variant='ghost'
                  onClick={() => {
                    if (issue.nodeId) props.onSelect(issue.nodeId)
                  }}
                >
                  <strong>
                    {props.graph.nodes.find((node) => node.id === issue.nodeId)
                      ?.name || t('Unnamed node')}
                  </strong>
                  <span>{t(issue.message)}</span>
                </Button>
              ) : (
                <p>{t(issue.message)}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
