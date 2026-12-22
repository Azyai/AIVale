import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'

import type { WorkflowScenario } from '../scenario-catalog'

function groupSteps(scenario: WorkflowScenario) {
  const levels = new Map([['start', 0]])
  const groups: WorkflowScenario['stages'][] = []
  for (const stage of scenario.stages) {
    const level =
      1 + Math.max(...stage.from.map((source) => levels.get(source) ?? 0))
    levels.set(stage.id, level)
    const group = groups[level - 1] ?? []
    group.push(stage)
    groups[level - 1] = group
  }
  return groups
}

export function WorkflowScenarioPreview(props: {
  scenario: WorkflowScenario
  linked: boolean
}) {
  const { t } = useTranslation()
  const example = t(props.scenario.example)
  return (
    <dl className='workflow-scenario-spec mt-5'>
      {props.linked ? (
        <div>
          <dt>{t('Task input')}</dt>
          <dd>
            {t(
              'Enter your own question after publishing. The workflow searches this knowledge base before sending the results to the Agents.'
            )}
          </dd>
        </div>
      ) : (
        <div>
          <dt>{t('Example task')}</dt>
          <dd>
            <p>{example}</p>
            <CopyButton
              value={example}
              size='sm'
              className='mt-1 max-w-full whitespace-normal'
              aria-label={t('Copy example task')}
            >
              {t('Copy example task')}
            </CopyButton>
          </dd>
        </div>
      )}
      <div>
        <dt>{t('Workflow steps')}</dt>
        <dd>
          <ol className='workflow-scenario-steps'>
            {props.linked && <li>{t('Knowledge retrieval')}</li>}
            {groupSteps(props.scenario).map((group) => (
              <li key={group[0].id}>
                {group.map((stage) => t(stage.name)).join(' + ')}
              </li>
            ))}
          </ol>
        </dd>
      </div>
      <div>
        <dt>{t('Deliverable')}</dt>
        <dd>{t(props.scenario.deliverable)}</dd>
      </div>
    </dl>
  )
}
