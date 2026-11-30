import { useTranslation } from 'react-i18next'

import { Markdown } from '@/components/ui/markdown'
import { knowledgeSearchSchema } from '@/features/knowledge/schemas'

import type { WorkflowRun } from './api'

function parseKnowledgeOutput(output: string) {
  try {
    const parsed = knowledgeSearchSchema.safeParse(JSON.parse(output))
    return parsed.success ? parsed.data : undefined
  } catch {
    return undefined
  }
}

export function WorkflowKnowledgeResult(props: { output: string }) {
  const { t } = useTranslation()
  const result = parseKnowledgeOutput(props.output)
  if (!result) return <Markdown breaks>{props.output}</Markdown>
  return (
    <>
      {result.retrieval_degraded && (
        <p className='text-muted-foreground mb-2 text-sm'>
          {t(
            'Semantic retrieval is temporarily unavailable. Showing keyword results.'
          )}
        </p>
      )}
      {result.hits.length ? (
        <ol className='grid gap-4'>
          {result.hits.map((hit) => (
            <li key={hit.id} className='min-w-0 border-t pt-3'>
              <p className='text-sm font-medium'>
                {hit.document_name} ·{' '}
                {t('Chunk {{number}}', { number: hit.ordinal })}
                {hit.heading && ` · ${hit.heading}`}
              </p>
              <p className='mt-2 [overflow-wrap:anywhere] whitespace-pre-wrap'>
                {hit.content}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p className='text-muted-foreground text-sm'>
          {t('No matching passages')}.{' '}
          {t(
            'Try words used in your source documents, or import a relevant document.'
          )}
        </p>
      )}
    </>
  )
}

export function WorkflowKnowledgeSources(props: { run: WorkflowRun }) {
  const nodes = props.run.graph.nodes.filter((node) => {
    const state = props.run.nodes[node.id]
    return (
      node.kind === 'knowledge' &&
      state?.status === 'succeeded' &&
      !!parseKnowledgeOutput(state.output)
    )
  })
  if (!nodes.length) return null
  return (
    <div className='mt-4 grid gap-4'>
      {nodes.map((node) => (
        <section key={node.id} aria-label={node.name}>
          <h4 className='mb-2 text-sm font-semibold'>{node.name}</h4>
          <WorkflowKnowledgeResult output={props.run.nodes[node.id].output} />
        </section>
      ))}
    </div>
  )
}

