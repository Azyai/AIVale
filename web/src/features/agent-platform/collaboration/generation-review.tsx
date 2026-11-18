import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'

import type { AgentSummary } from '../agents/schemas'
import type { WorkflowGraph } from './api'
import { WorkflowCanvas } from './canvas'

export function GenerationReview(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  current: WorkflowGraph
  proposed: WorkflowGraph
  agents: AgentSummary[]
  disabled: boolean
  onApply: () => void
  onDiscard: () => void
}) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState('')
  const node = props.proposed.nodes.find((item) => item.id === selected)
  const agent = props.agents.find((item) => item.id === node?.agent_id)
  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={t('Review the generated workflow')}
      description={t(
        'Compare the proposed steps before replacing your canvas. Applying a proposal does not save, publish or run it.'
      )}
      contentClassName='workflow-review-dialog sm:max-w-6xl'
      bodyClassName='workflow-review-body'
      footer={
        <>
          <Button
            variant='ghost'
            disabled={props.disabled}
            onClick={props.onDiscard}
          >
            {t('Discard proposal')}
          </Button>
          <Button variant='outline' onClick={() => props.onOpenChange(false)}>
            {t('Review later')}
          </Button>
          <Button disabled={props.disabled} onClick={props.onApply}>
            {t('Apply to canvas')}
          </Button>
        </>
      }
    >
      <div className='workflow-review-summary'>
        <p>
          <strong>{t('Current canvas')}</strong>
          <span>
            {t('{{nodes}} nodes · {{edges}} connections', {
              nodes: props.current.nodes.length,
              edges: props.current.edges.length,
            })}
          </span>
        </p>
        <p>
          <strong>{t('Proposed workflow')}</strong>
          <span>
            {t('{{nodes}} nodes · {{edges}} connections', {
              nodes: props.proposed.nodes.length,
              edges: props.proposed.edges.length,
            })}
          </span>
        </p>
      </div>
      <div className='workflow-review-layout'>
        <WorkflowCanvas
          graph={props.proposed}
          selected={selected}
          onSelect={setSelected}
          preview
        />
        <section
          className='workflow-review-steps'
          aria-label={t('Proposed steps')}
        >
          <h3>{t('Proposed steps')}</h3>
          <p>{t('Select a step to inspect its task and connections.')}</p>
          {props.proposed.nodes.map((item) => (
            <Button
              key={item.id}
              variant={selected === item.id ? 'secondary' : 'ghost'}
              className='workflow-review-step'
              aria-pressed={selected === item.id}
              onClick={() => setSelected(item.id)}
            >
              {item.name}
            </Button>
          ))}
          {node && (
            <div className='workflow-review-detail'>
              <h4>{node.name}</h4>
              {node.agent_id && (
                <p>
                  {agent?.name ?? t('Published Agent')} · {t('Version')}{' '}
                  {node.version_id}
                </p>
              )}
              {node.model && <p>{node.model}</p>}
              {node.task && <p className='whitespace-pre-wrap'>{node.task}</p>}
              <h4>{t('Next steps')}</h4>
              {props.proposed.edges
                .filter((edge) => edge.source === node.id)
                .map((edge) => (
                  <p key={edge.id}>
                    {
                      props.proposed.nodes.find(
                        (item) => item.id === edge.target
                      )?.name
                    }
                    {edge.route && ` · ${edge.route}`}
                  </p>
                ))}
              {node.kind === 'output' && <p>{t('Final answer')}</p>}
            </div>
          )}
        </section>
      </div>
      <p className='workflow-review-footnote'>
        {t(
          'Your current canvas can be restored with Undo after applying this proposal.'
        )}
      </p>
    </Dialog>
  )
}
