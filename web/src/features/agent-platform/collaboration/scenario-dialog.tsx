import { useCallback, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { listKnowledgeBases } from '@/features/knowledge/api'
import { useKnowledgeQuery } from '@/features/knowledge/queries'

import { agentRolePresets } from '../agents/role-presets'
import { DefaultResourceError, installWorkflowScenario } from '../defaults'
import { useWorkspaceWriteAttempt } from '../hooks/use-workspace-write-attempt'
import type { WorkspaceWriteSession } from '../lib/workspace-write-transport'
import {
  isSearchableScenarioBase,
  type WorkflowScenario,
} from '../scenario-catalog'
import type { useStudioDirectory } from '../studio-catalog-api'
import { WorkflowScenarioPreview } from './scenario-preview'
import { WorkflowScenarioSource } from './scenario-source'

export function WorkflowScenarioDialog(props: {
  scenario: WorkflowScenario
  directory: ReturnType<typeof useStudioDirectory>
  session: WorkspaceWriteSession
  initialWorkspaceId?: string
  onClose: () => void
  onCreateWorkspace: () => void
  onInstalled: (result: {
    workspaceId: string
    workflowId: string
    name: string
    exampleTask: string
  }) => void
}) {
  const { t } = useTranslation()
  const selectId = useId()
  const [chosenId, setChosenId] = useState(props.initialWorkspaceId)
  // An empty selection still requires a source. Never fall back to the sample silently.
  const [knowledgeId, setKnowledgeId] = useState<string>()
  const linked = knowledgeId !== undefined
  const clearSelection = useCallback(() => {
    setKnowledgeId((current) => (current === undefined ? undefined : ''))
  }, [])
  const [busy, setBusy] = useState(false)
  const [errorKey, setErrorKey] = useState('')
  const attempt = useWorkspaceWriteAttempt(props.session)
  const workspaces = props.directory.workspaces.filter(
    (item) => item.status === 'active'
  )
  const defaultId =
    workspaces.find((item) => item.personal)?.id ??
    (workspaces.length === 1 ? workspaces[0].id : '')
  const workspaceId = chosenId ?? defaultId
  const ready =
    props.directory.query.data?.kind === 'ready' &&
    !props.directory.query.isError &&
    props.directory.query.fetchStatus !== 'paused'
  const valid = ready && workspaces.some((item) => item.id === workspaceId)
  const role = agentRolePresets[props.scenario.roleKey]
  const query = useKnowledgeQuery(
    {
      workspaceId,
      session: props.session,
      enabled: valid && linked,
      canWrite: false,
      onDenied: clearSelection,
    },
    ['bases'],
    (signal) => listKnowledgeBases(workspaceId, signal)
  )
  const bases = query.live
    ? (query.data?.items.filter(isSearchableScenarioBase) ?? [])
    : []
  const selected = bases.find((base) => base.id === knowledgeId)
  const canPublish = valid && !busy && (!linked || Boolean(selected))
  const directoryFailed =
    props.directory.query.isError ||
    props.directory.query.fetchStatus === 'paused' ||
    props.directory.query.data?.kind === 'unavailable'

  async function install() {
    if (!canPublish) return
    const controller = attempt.begin()
    if (!controller) return
    setBusy(true)
    setErrorKey('')
    try {
      const result = await installWorkflowScenario(
        props.session,
        workspaceId,
        props.scenario.key,
        controller.signal,
        knowledgeId
      )
      if (attempt.current(controller)) {
        props.onInstalled({
          ...result,
          name: selected
            ? `${t(props.scenario.name)} · ${selected.name}`
            : t(props.scenario.name),
          exampleTask: linked ? '' : t(props.scenario.example),
        })
      }
    } catch (error) {
      if (!attempt.current(controller)) return
      let key =
        'Unable to finish creating this workflow. Check your connection and retry.'
      if (error instanceof DefaultResourceError) {
        switch (error.reason) {
          case 'no-workspace':
            key = 'Choose a workspace where you can create and publish Agents.'
            break
          case 'knowledge-unavailable':
            key =
              'Choose a knowledge base with searchable passages in this workspace.'
            clearSelection()
            void query.refetch()
            break
          case 'model-unavailable':
            key =
              'Connect an available text model in this workspace, then try again.'
            break
          case 'conflict':
            key =
              'A template resource has been edited or shares an existing name. Check the saved Agents and workflows in this workspace.'
            break
          case 'budget-unavailable':
            key =
              'This workspace budget cannot cover the template. Ask a workspace administrator to review its limits.'
            break
        }
      }
      setErrorKey(key)
    } finally {
      if (attempt.current(controller)) setBusy(false)
      attempt.finish(controller)
    }
  }
  return (
    <Dialog
      open
      title={t(props.scenario.name)}
      description={t(props.scenario.description)}
      contentClassName='agent-studio workflow-scenario-dialog'
      onOpenChange={(open) => {
        if (!open && !busy) props.onClose()
      }}
      showCloseButton={!busy}
      footer={
        <Button disabled={!canPublish} onClick={() => void install()}>
          {busy ? t('Publishing...') : t('Create and publish')}
        </Button>
      }
    >
      {directoryFailed && (
        <ErrorState
          title={t('Unable to load workspaces')}
          onRetry={() => void props.directory.query.refetch()}
        />
      )}
      {!directoryFailed && !ready && <LoadingState />}
      {ready && (
        <Field className='workflow-scenario-workspace'>
          {workspaces.length > 0 ? (
            <>
              <FieldLabel htmlFor={selectId}>{t('Workspace')}</FieldLabel>
              <NativeSelect
                id={selectId}
                className='w-full'
                value={valid ? workspaceId : ''}
                disabled={busy}
                onChange={(event) => {
                  setChosenId(event.target.value)
                  clearSelection()
                  setErrorKey('')
                }}
              >
                <NativeSelectOption value='' disabled>
                  {t('Choose a workspace')}
                </NativeSelectOption>
                {workspaces.map((item) => (
                  <NativeSelectOption key={item.id} value={item.id}>
                    {item.name} ({t(item.personal ? 'Personal' : 'Team')})
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <p>
                {t(
                  'Publishes the workflow and its {{agent}} Agent here. Model usage starts when you run a task.',
                  { agent: t(role.titleKey) }
                )}
              </p>
            </>
          ) : (
            <>
              <p>{t('Create a workspace first')}</p>
              <Button variant='outline' onClick={props.onCreateWorkspace}>
                {t('Create workspace')}
              </Button>
            </>
          )}
        </Field>
      )}
      {valid && (
        <WorkflowScenarioSource
          workspaceId={workspaceId}
          value={linked ? (selected?.id ?? '') : undefined}
          disabled={busy}
          failed={query.isError || query.fetchStatus === 'paused'}
          loading={!query.live}
          bases={bases}
          onChange={(id) => {
            setKnowledgeId(id)
            setErrorKey('')
          }}
          onRefresh={() => void query.refetch()}
        />
      )}
      <WorkflowScenarioPreview scenario={props.scenario} linked={linked} />
      {errorKey && (
        <p role='alert' className='text-destructive mt-3 text-sm'>
          {t(errorKey)}
        </p>
      )}
    </Dialog>
  )
}
