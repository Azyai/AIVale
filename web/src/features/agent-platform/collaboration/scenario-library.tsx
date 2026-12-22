import {
  BookOpenCheck,
  ChevronRight,
  Clapperboard,
  ContactRound,
  Headset,
  ListTree,
  NotebookPen,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import { agentRoleGroups, agentRolePresets } from '../agents/role-presets'
import { StudioWorkspaceCreate } from '../components/studio-workspace-picker'
import {
  workflowScenarios,
  type WorkflowScenarioKey,
} from '../scenario-catalog'
import type { useStudioDirectory } from '../studio-catalog-api'
import { WorkflowScenarioDialog } from './scenario-dialog'

const icons = {
  'short-drama': Clapperboard,
  'decision-brief': NotebookPen,
  'delivery-plan': ListTree,
  'after-sales': Headset,
  onboarding: ContactRound,
  'product-support': BookOpenCheck,
}

export function WorkflowScenarioLibrary(props: {
  directory: ReturnType<typeof useStudioDirectory>
  workspaceId?: string
  onInstalled: (result: {
    workspaceId: string
    workflowId: string
    name: string
    exampleTask: string
  }) => void
}) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<WorkflowScenarioKey>()
  const [creating, setCreating] = useState(false)
  const [workspaceId, setWorkspaceId] = useState(props.workspaceId)
  const scenario = workflowScenarios.find((item) => item.key === selected)
  return (
    <section aria-label={t('Workflow templates')}>
      <Tabs defaultValue='planning' className='mt-2.5 gap-0'>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <h3 className='workflow-section-heading'>
            {t('Workflow templates')}
          </h3>
          <TabsList
            variant='line'
            aria-label={t('Workflow templates')}
            className='max-w-full group-data-horizontal/tabs:h-auto'
          >
            {agentRoleGroups.map((group) => (
              <TabsTrigger
                key={group.key}
                value={group.key}
                className='min-h-9 whitespace-normal'
              >
                {t(group.titleKey)}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {agentRoleGroups.map((group) => (
          <TabsContent
            key={group.key}
            value={group.key}
            className='workflow-scenario-library'
          >
            <ul>
              {workflowScenarios
                .filter(
                  (item) => agentRolePresets[item.roleKey].group === group.key
                )
                .map((item) => {
                  const Icon = icons[item.key]
                  return (
                    <li key={item.key}>
                      <Button
                        variant='ghost'
                        className='workflow-scenario-entry'
                        aria-haspopup='dialog'
                        disabled={!props.directory.session}
                        onClick={() => setSelected(item.key)}
                      >
                        <Icon
                          className='workflow-scenario-icon'
                          aria-hidden='true'
                        />
                        <strong>{t(item.name)}</strong>
                        <span>{t(item.deliverable)}</span>
                        <ChevronRight
                          className='workflow-scenario-arrow'
                          aria-hidden='true'
                        />
                      </Button>
                    </li>
                  )
                })}
            </ul>
          </TabsContent>
        ))}
      </Tabs>
      {scenario && props.directory.session && !creating && (
        <WorkflowScenarioDialog
          key={scenario.key}
          scenario={scenario}
          directory={props.directory}
          session={props.directory.session}
          initialWorkspaceId={workspaceId}
          onClose={() => setSelected(undefined)}
          onCreateWorkspace={() => setCreating(true)}
          onInstalled={(result) => {
            setSelected(undefined)
            props.onInstalled(result)
          }}
        />
      )}
      <StudioWorkspaceCreate
        hideTrigger
        open={creating}
        onOpenChange={setCreating}
        onCreated={(id) => {
          setWorkspaceId(id)
          setCreating(false)
        }}
      />
    </section>
  )
}
