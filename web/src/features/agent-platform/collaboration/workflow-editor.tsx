import { Link } from '@tanstack/react-router'
import {
  Bot,
  BookOpen,
  GitBranch,
  GitMerge,
  Play,
  Save,
  Send,
  Sparkles,
  Settings2,
  X,
  Wrench,
  Library,
  Undo2,
  Redo2,
  UserRoundCheck,
} from 'lucide-react'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { AgentRuntimeSettingsLink } from '@/features/agent-platform/components/agent-runtime-settings-link'
import { WalletBillingNote } from '@/features/agent-platform/components/wallet-billing-note'
import { randomUUID } from '@/lib/random-id'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import { listAgents, listAllAgentModelOptions } from '../agents/api'
import { usePrivateAgentQuery } from '../agents/queries'
import type { AgentSummary } from '../agents/schemas'
import { useWorkspaceWriteAttempt } from '../hooks/use-workspace-write-attempt'
import type { WorkspaceWriteSession } from '../lib/workspace-write-transport'
import { AgentRunApiError, createPublishedRun, getRun } from '../runs/api'
import {
  cancelWorkflow,
  reviewWorkflow,
  getWorkflowRun,
  listWorkflowRuns,
  publishWorkflow,
  saveWorkflow,
  startWorkflow,
  WorkflowWriteError,
  type Workflow,
  type WorkflowGraph,
} from './api'
import { WorkflowCanvas } from './canvas'
import { statusKeys } from './constants'
import { GenerationReview } from './generation-review'
import { checkWorkflowGraph } from './graph-checks'
import { GraphReadiness } from './graph-readiness'
import { WorkflowNodeEditor } from './node-editor'
import { WorkflowRunView } from './run-view'
import {
  emptyGraph,
  generatedGraph,
  teamTemplate,
  textToolsTemplate,
} from './templates'
import { useWorkflowDraft } from './use-workflow-draft'

export function WorkflowEditor(props: {
  workspaceId: string
  session: WorkspaceWriteSession
  initial?: Workflow
  canWrite: boolean
  canPublish: boolean
  workerEnabled?: boolean
  onDirty: (dirty: boolean) => void
  onSaved: (id: string) => void
}) {
  const { t } = useTranslation()
  const isPlatformAdministrator = useAuthStore(
    (state) => state.auth.user?.role === ROLE.SUPER_ADMIN
  )
  const [saved, setSaved] = useState(props.initial)
  const draft = useWorkflowDraft({
    name: props.initial?.name ?? t('New workflow'),
    graph: props.initial?.graph ?? {
      ...emptyGraph,
      nodes: emptyGraph.nodes.map((node) => ({
        ...node,
        name: t(node.name),
      })),
    },
  })
  const { name, graph, dirty } = draft
  const graphIssues = useMemo(() => checkWorkflowGraph(graph), [graph])
  const [selected, setSelected] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<'discard' | 'cancel' | null>(null)
  const [lost, setLost] = useState(false)
  const [notice, setNotice] = useState('')
  const [task, setTask] = useState('')
  const taskTooLarge = new TextEncoder().encode(task).length > 12000
  const taskField = useRef<HTMLTextAreaElement>(null)
  const taskFieldId = useId()
  const [focusTask, setFocusTask] = useState(false)
  useEffect(() => {
    if (!focusTask) return
    taskField.current?.focus()
    setFocusTask(false)
  }, [focusTask])
  const [agentSearch, setAgentSearch] = useState('')
  const [view, setView] = useState<'edit' | 'run'>('edit')
  useEffect(() => {
    if (
      view === 'edit' &&
      selected &&
      !graph.nodes.some((node) => node.id === selected)
    ) {
      setSelected('')
    }
  }, [graph.nodes, selected, view])
  const [runID, setRunID] = useState('')
  const [planningID, setPlanningID] = useState('')
  const [planner, setPlanner] = useState('')
  const createKey = useRef(randomUUID())
  const runIntent = useRef<{
    key: string
    workflow: string
    input: { input: string; version_id: string }
  } | null>(null)
  const planIntent = useRef<{
    key: string
    agent: string
    input: {
      input: { text: string }
      version_id: string
    }
  } | null>(null)
  const appliedPlan = useRef('')
  const planningAgents = useRef<AgentSummary[]>([])
  const [proposal, setProposal] = useState<WorkflowGraph | null>(null)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [uncertain, setUncertain] = useState<'run' | 'plan' | null>(null)
  const attempt = useWorkspaceWriteAttempt(props.session)
  const models = usePrivateAgentQuery(
    ['workflow-models', props.workspaceId],
    props.session,
    props.canWrite && !lost,
    (signal) => listAllAgentModelOptions(props.workspaceId, signal),
    30000
  )
  const modelAvailable =
    !models.isError &&
    models.data?.kind === 'ready' &&
    models.data.data.items.some((item) => item.available)
  const modelLoadFailed =
    models.isError ||
    models.data?.kind === 'unavailable' ||
    models.fetchStatus === 'paused'
  let modelBlocker: string | undefined
  let modelRecovery: ReactNode
  if (modelLoadFailed) {
    modelBlocker = t('Unable to load models.')
    modelRecovery = (
      <Button variant='outline' size='sm' onClick={() => void models.refetch()}>
        {t('Retry')}
      </Button>
    )
  } else if (models.data?.kind !== 'ready') {
    modelBlocker = t('Checking available models…')
  } else if (!modelAvailable) {
    modelBlocker = isPlatformAdministrator
      ? t('Connect a model to run your Agents')
      : t('Ask your administrator to connect a model channel.')
    if (isPlatformAdministrator) {
      modelRecovery = (
        <Button variant='outline' size='sm' render={<Link to='/channels' />}>
          {t('Configure models')}
        </Button>
      )
    }
  }
  const directory = usePrivateAgentQuery(
    ['workflow-agents', props.workspaceId, agentSearch],
    props.session,
    props.canWrite,
    (signal) =>
      listAgents(
        props.workspaceId,
        {
          page: 1,
          page_size: 100,
          sort: 'id:asc',
          q: agentSearch,
          status: 'active',
          tag: '',
        },
        signal
      )
  )
  const agents = useMemo(
    () =>
      !directory.isError && directory.data?.kind === 'ready'
        ? directory.data.data.items.filter((agent) => agent.current_version_id)
        : [],
    [directory.isError, directory.data]
  )
  const history = usePrivateAgentQuery(
    ['workflow-runs', props.workspaceId],
    props.session,
    Boolean(saved && view === 'run'),
    (signal) => listWorkflowRuns(props.workspaceId, signal),
    5000
  )
  const observation = usePrivateAgentQuery(
    ['workflow-execution', props.workspaceId, runID],
    props.session,
    Boolean(runID),
    (signal) => getWorkflowRun(props.workspaceId, runID, signal),
    1500
  )
  const planning = usePrivateAgentQuery(
    ['workflow-planning', props.workspaceId, planningID],
    props.session,
    Boolean(planningID),
    (signal) => getRun(props.workspaceId, planningID, signal),
    1500
  )
  const run =
    !observation.isError && observation.data?.kind === 'ready'
      ? observation.data.data
      : undefined
  const plan =
    !planning.isError && planning.data?.kind === 'ready'
      ? planning.data.data
      : undefined
  const pendingReview =
    run?.status === 'running'
      ? run.graph.nodes.find(
          (node) => run.nodes[node.id]?.status === 'waiting_review'
        )?.id
      : undefined
  const reviewRunId = run?.id
  useEffect(() => {
    if (pendingReview && reviewRunId) {
      setSettingsOpen(true)
      setSelected(pendingReview)
    }
  }, [pendingReview, reviewRunId])
  const planningActive = Boolean(
    planningID &&
    !['succeeded', 'failed', 'cancelled', 'timed_out'].includes(
      plan?.status ?? 'queued'
    )
  )
  const locked =
    busy || planningActive || uncertain !== null || !props.canWrite || lost
  const needsModels = graph.nodes.some((node) =>
    ['agent', 'router'].includes(node.kind)
  )
  const saveNeeded = dirty || !saved
  const version = saved?.published_version_id
  const published = !saveNeeded && Boolean(version)
  const workerBlocker =
    props.workerEnabled === false
      ? t('Ask an administrator to enable workflow execution.')
      : undefined
  const planningBlocker = workerBlocker ?? modelBlocker
  const graphModelBlocker = needsModels ? modelBlocker : undefined
  const runReady = published && !workerBlocker && !graphModelBlocker
  const canPublish =
    !locked &&
    !saveNeeded &&
    !published &&
    props.canPublish &&
    graphIssues.length === 0 &&
    !graphModelBlocker

  let lifecycleNote: string | undefined
  if (saveNeeded) {
    lifecycleNote = t('Save and publish your changes before running.')
  } else if (!published && !props.canPublish) {
    lifecycleNote = t('Ask a workspace administrator to publish this workflow.')
  } else if (!published && graphIssues.length > 0) {
    lifecycleNote = t(
      'Resolve the workflow check items on the canvas before publishing.'
    )
  } else if (!published) {
    lifecycleNote =
      graphModelBlocker ?? t('Publish a version to run this workflow.')
  } else {
    lifecycleNote = workerBlocker ?? graphModelBlocker
  }

  const planningAgent = planner
    ? agents.find((item) => item.id === planner)
    : agents[0]
  const onDirty = props.onDirty
  useEffect(() => {
    onDirty(dirty || proposal !== null)
    return () => onDirty(false)
  }, [dirty, proposal, onDirty])
  useEffect(() => {
    if (!plan || appliedPlan.current === plan.id) return
    if (plan.status === 'succeeded') {
      appliedPlan.current = plan.id
      try {
        const next = generatedGraph(
          plan.result?.text ?? '',
          planningAgents.current
        )
        setProposal(next)
        setNotice(t('Your workflow proposal is ready to review.'))
      } catch {
        setNotice(
          t(
            'The Agent did not return a valid workflow. Adjust the task and generate again.'
          )
        )
      }
    } else if (['failed', 'cancelled', 'timed_out'].includes(plan.status)) {
      appliedPlan.current = plan.id
      setNotice(
        t(
          'Workflow generation stopped. Review its run history before trying again.'
        )
      )
    }
  }, [plan, t])

  function change(next: WorkflowGraph, group?: string) {
    draft.edit({ graph: next }, group)
  }
  async function operate(
    action: (signal: AbortSignal) => Promise<void>,
    failureNotice?: string
  ) {
    if (busy) return
    const controller = attempt.begin()
    if (!controller) return
    setBusy(true)
    setNotice('')
    try {
      await action(controller.signal)
    } catch (error) {
      if (!attempt.current(controller)) return
      if (
        error instanceof WorkflowWriteError ||
        error instanceof AgentRunApiError
      ) {
        if ([401, 403, 404].includes(error.status ?? 0)) setLost(true)
        if (
          error.status &&
          error.status < 500 &&
          !['AG_IDEMPOTENCY_CONFLICT', 'AG_REQUEST_IN_PROGRESS'].includes(
            error.code
          ) &&
          error.code !== 'INVALID_RESPONSE'
        ) {
          runIntent.current = null
          planIntent.current = null
          setUncertain(null)
        }
      }
      if (
        error instanceof WorkflowWriteError &&
        error.code === 'AG_DRAFT_REVISION_CONFLICT'
      ) {
        setNotice(
          t('This workflow changed elsewhere. Reopen it before editing.')
        )
      } else if (
        error instanceof WorkflowWriteError &&
        error.code === 'AG_BUDGET_EXCEEDED'
      ) {
        setNotice(
          t(
            'The combined node budgets exceed the workspace limit. Reduce the node budgets.'
          )
        )
      } else if (
        (error instanceof WorkflowWriteError ||
          error instanceof AgentRunApiError) &&
        error.code === 'AG_FUNDING_UNAVAILABLE'
      ) {
        setNotice(
          t(
            'Your wallet balance is insufficient. Top up your wallet and try again.'
          )
        )
      } else if (
        (error instanceof WorkflowWriteError ||
          error instanceof AgentRunApiError) &&
        error.code === 'AG_RUNTIME_UNAVAILABLE'
      ) {
        setNotice(t('Agent execution is unavailable'))
      } else if (
        error instanceof WorkflowWriteError &&
        error.code === 'AG_INVALID_ARGUMENT'
      ) {
        const field = error.fields.find(
          (path) => path.startsWith('graph.nodes.') && path.endsWith('.model')
        )
        const node =
          field &&
          graph.nodes.find((item) => field === `graph.nodes.${item.id}.model`)
        if (node) {
          setView('edit')
          setSelected(node.id)
          setNotice(
            t('Choose an available model for {{node}}.', { node: node.name })
          )
        } else if (
          error.fields.some(
            (path) => path === 'graph' || path.startsWith('graph.')
          )
        ) {
          setView('edit')
          setNotice(
            t(
              'Check the selected Agent versions, node budgets, and canvas connections.'
            )
          )
        } else if (error.fields.includes('input')) {
          setNotice(t('Enter a question within the input limit.'))
        } else {
          setNotice(
            t(
              'Check the workflow name and canvas configuration, then try again.'
            )
          )
        }
      } else {
        setNotice(
          t(
            failureNotice ??
              'The operation was not confirmed. Check the connection, Agent versions, wallet balance and workflow connections, then retry.'
          )
        )
      }
    } finally {
      if (attempt.current(controller)) setBusy(false)
      attempt.finish(controller)
    }
  }
  async function save(signal: AbortSignal) {
    const result = await saveWorkflow(
      props.workspaceId,
      saved?.id,
      {
        name,
        description: saved?.description ?? '',
        expected_revision: saved?.revision ?? 0,
        graph,
      },
      createKey.current,
      props.session,
      signal
    )
    setSaved(result)
    draft.accept({ name: result.name, graph: result.graph ?? graph })
    props.onSaved(result.id)
    setNotice(t('Workflow saved.'))
  }
  async function start(signal: AbortSignal) {
    if (!runIntent.current) {
      if (!saved?.published_version_id) return
      runIntent.current = {
        key: randomUUID(),
        workflow: saved.id,
        input: {
          input: task,
          version_id: saved.published_version_id,
        },
      }
    }
    setUncertain('run')
    const intent = runIntent.current
    const receipt = await startWorkflow(
      props.workspaceId,
      intent.workflow,
      intent.input,
      intent.key,
      props.session,
      signal
    )
    runIntent.current = null
    setUncertain(null)
    setRunID(receipt.id)
    setView('run')
    setSettingsOpen(true)
    void history.refetch()
  }
  async function generate(signal: AbortSignal) {
    if (!planIntent.current) {
      const agent = planningAgent
      if (!agent?.current_version_id) return
      planningAgents.current = [...agents]
      const example = teamTemplate(agents, [
        'Research the task',
        'Evaluate risks',
        'Synthesize the final answer',
      ])
      const prompt = `Design an executable Agent workflow for this task: ${task}\nReturn only JSON using this schema and example: ${JSON.stringify(example)}\nChoose a single Agent for simple tasks; use sequential, parallel or router nodes for complex tasks. Use 3-12 nodes, one start and one output, a connected directed acyclic graph, no loops. Allowed kinds: start, agent, router, join, output. Only agent/router nodes may have agent_id, version_id, task, budget_quota. Pin only these available Agent versions: ${JSON.stringify(agents.map((item) => ({ id: item.id, version_id: item.current_version_id, name: item.name })))}. Set budget_quota to 10000 per Agent. Every router outgoing edge requires a unique ASCII route label. Use concise node names and tasks in the user's language. Do not claim tools or sources unavailable to these Agents.`
      planIntent.current = {
        key: randomUUID(),
        agent: agent.id,
        input: {
          version_id: agent.current_version_id,
          input: { text: prompt },
        },
      }
    }
    setUncertain('plan')
    const intent = planIntent.current
    const receipt = await createPublishedRun(
      props.workspaceId,
      intent.agent,
      intent.input,
      intent.key,
      props.session,
      signal
    )
    planIntent.current = null
    setUncertain(null)
    setPlanningID(receipt.id)
  }
  function add(
    kind: 'agent' | 'router' | 'join' | 'tool' | 'review' | 'knowledge'
  ) {
    const agent = agents[0]
    const id = `node_${randomUUID().slice(0, 8)}`
    const reference =
      ['agent', 'router'].includes(kind) && agent
        ? {
            agent_id: agent.id,
            version_id: agent.current_version_id ?? undefined,
            task: '',
            budget_quota: '10000',
          }
        : {}
    change({
      ...graph,
      nodes: [
        ...graph.nodes,
        {
          id,
          kind,
          name: t(
            {
              agent: 'Agent',
              router: 'Intent router',
              join: 'Merge results',
              tool: 'Tool',
              review: 'Human review',
              knowledge: 'Knowledge retrieval',
            }[kind]
          ),
          x: 280 + graph.nodes.length * 25,
          y: 100 + graph.nodes.length * 35,
          ...reference,
          ...(kind === 'tool' ? { tool_id: 'trim' } : {}),
          ...(kind === 'knowledge' ? { knowledge_top_k: 4 } : {}),
        },
      ],
    })
    setSelected(id)
  }
  const selectedNode = graph.nodes.find((node) => node.id === selected)
  let saveState = saved ? 'Draft saved' : 'Not saved yet'
  if (dirty) saveState = 'Unsaved changes'
  const historyItems =
    saved && !history.isError && history.data?.kind === 'ready'
      ? history.data.data.filter((item) => item.workflow_id === saved.id)
      : []
  const executionPlaceholder = historyItems.length
    ? t('Choose an execution')
    : t('No executions yet')
  let executionHint: string | undefined
  if (historyItems.length) {
    executionHint = t('Select an execution to see its progress and results.')
  } else if (runReady) {
    executionHint = t(
      'Send a task to see each step’s progress and results here.'
    )
  }

  let executionCanvas: ReactNode
  if (runID && (observation.isError || observation.fetchStatus === 'paused')) {
    executionCanvas = (
      <ErrorState
        title={t('Unable to load execution')}
        onRetry={() => void observation.refetch()}
      />
    )
  } else if (run) {
    executionCanvas = (
      <WorkflowCanvas
        key={run.id}
        graph={run.graph}
        run={run}
        selected={selected}
        onSelect={setSelected}
      />
    )
  } else if (runID) {
    executionCanvas = <LoadingState />
  } else {
    executionCanvas = (
      <EmptyState
        icon={Play}
        title={executionPlaceholder}
        description={executionHint}
      />
    )
  }

  let plannerDirectoryStatus: ReactNode
  if (directory.isError || directory.data?.kind === 'unavailable') {
    plannerDirectoryStatus = (
      <ErrorState
        title={t('Unable to load Agents')}
        onRetry={() => void directory.refetch()}
      />
    )
  } else if (directory.isFetching) {
    plannerDirectoryStatus = <LoadingState />
  } else if (!agents.length) {
    plannerDirectoryStatus = (
      <p className='text-muted-foreground text-sm'>
        {t('Create and publish an Agent before adding it to a workflow.')}{' '}
        <Link
          to='/agent-platform/w/$workspace_id/agents'
          params={{ workspace_id: props.workspaceId }}
          className='underline underline-offset-4'
        >
          {t('My Agents')}
        </Link>
      </p>
    )
  }
  if (lost) {
    return (
      <EmptyState
        title={t('Workspace unavailable')}
        description={t('Choose a workspace you can access.')}
      />
    )
  }
  return (
    <div
      className={`workflow-workspace ${view === 'run' ? 'is-execution' : ''}`}
      onBlurCapture={draft.endGroup}
      onKeyDown={(event) => {
        if (
          locked ||
          view !== 'edit' ||
          event.defaultPrevented ||
          !(event.metaKey || event.ctrlKey) ||
          event.altKey
        ) {
          return
        }
        const target = event.target as HTMLElement
        if (
          target.closest(
            'input, textarea, select, [contenteditable="true"], [role="dialog"]'
          )
        ) {
          return
        }
        if (event.key.toLowerCase() === 'z') {
          event.preventDefault()
          if (event.shiftKey) draft.redo()
          else draft.undo()
        } else if (event.key.toLowerCase() === 'y' && !event.metaKey) {
          event.preventDefault()
          draft.redo()
        }
      }}
    >
      <div className='workflow-toolbar'>
        <div className='workflow-title-group'>
          <Input
            aria-label={t('Workflow name')}
            className='workflow-title-input'
            value={name}
            disabled={locked}
            onChange={(event) => {
              draft.edit({ name: event.target.value }, 'workflow-name')
            }}
          />
          <p className='workflow-save-state' role='status'>
            {t(saveState)}
            {saved?.published_version_id && (
              <span>
                {' '}
                · {t('Published version')} {saved.published_version_id}
              </span>
            )}
          </p>
        </div>
        <div className='workflow-toolbar-actions'>
          <Button
            variant={view === 'edit' ? 'secondary' : 'ghost'}
            aria-pressed={view === 'edit'}
            onClick={() => setView('edit')}
          >
            {t('Canvas')}
          </Button>
          <Button
            variant={view === 'run' ? 'secondary' : 'ghost'}
            aria-pressed={view === 'run'}
            onClick={() => {
              setView('run')
              setSelected('')
              setSettingsOpen(true)
            }}
          >
            {t('Execution')}
          </Button>
          <Button
            variant='outline'
            aria-expanded={view === 'edit' && !selected && settingsOpen}
            onClick={() => {
              const close = view === 'edit' && !selected && settingsOpen
              setView('edit')
              setSelected('')
              setSettingsOpen(!close)
            }}
          >
            <Settings2 size={18} />
            {t('Task settings')}
          </Button>
          <Button
            variant={saveNeeded ? 'default' : 'outline'}
            disabled={locked || !saveNeeded}
            onClick={() => void operate(save)}
          >
            <Save size={15} />
            {t('Save')}
          </Button>
          {dirty && (
            <Button
              variant='ghost'
              disabled={locked}
              onClick={() => setConfirm('discard')}
            >
              {t('Discard changes')}
            </Button>
          )}
          {!published ? (
            <Button
              variant={saveNeeded ? 'outline' : 'default'}
              disabled={!canPublish}
              onClick={() =>
                void operate(async (signal) => {
                  if (!saved) return
                  const result = await publishWorkflow(
                    props.workspaceId,
                    saved.id,
                    saved.revision,
                    props.session,
                    signal
                  )
                  setSaved(result)
                  props.onSaved(result.id)
                  setNotice(t('Workflow published.'))
                })
              }
            >
              <Send size={15} />
              {t('Publish')}
            </Button>
          ) : (
            <Button
              disabled={
                busy ||
                !props.canWrite ||
                (uncertain !== 'run' && (locked || !runReady))
              }
              onClick={() => {
                setRunID('')
                setSelected('')
                setView('run')
                setSettingsOpen(true)
                setFocusTask(uncertain !== 'run')
              }}
            >
              <Play size={15} />
              {t('Run a task')}
            </Button>
          )}
        </div>
        {lifecycleNote && (
          <div className='workflow-next-step' role='status'>
            <span>{lifecycleNote}</span>
            {lifecycleNote === modelBlocker && modelRecovery}
            {lifecycleNote === workerBlocker && <AgentRuntimeSettingsLink />}
          </div>
        )}
      </div>
      {proposal && (
        <div className='workflow-proposal-banner'>
          <div>
            <Sparkles size={18} aria-hidden='true' />
            <p>
              <strong>{t('Your workflow proposal is ready to review.')}</strong>
              <span>
                {t(
                  'Your current canvas is unchanged. Compare the steps and apply when ready.'
                )}
              </span>
            </p>
          </div>
          <Button variant='outline' onClick={() => setReviewOpen(true)}>
            {t('Review proposal')}
          </Button>
        </div>
      )}
      {notice && (
        <p role='status' className='workflow-notice'>
          {notice}
        </p>
      )}
      <div
        className={`workflow-content ${selected || settingsOpen ? 'has-inspector' : ''}`}
      >
        <div className='workflow-graph-area'>
          {view === 'edit' && (
            <>
              <div
                className='workflow-palette'
                aria-label={t('Add a workflow node')}
              >
                <div
                  className='workflow-history-actions'
                  role='group'
                  aria-label={t('Edit history')}
                >
                  <Button
                    variant='ghost'
                    size='icon'
                    aria-label={t('Undo')}
                    title={t('Undo')}
                    disabled={locked || !draft.canUndo}
                    onClick={draft.undo}
                  >
                    <Undo2 size={18} />
                  </Button>
                  <Button
                    variant='ghost'
                    size='icon'
                    aria-label={t('Redo')}
                    title={t('Redo')}
                    disabled={locked || !draft.canRedo}
                    onClick={draft.redo}
                  >
                    <Redo2 size={18} />
                  </Button>
                </div>
                <Button
                  variant='ghost'
                  size='sm'
                  disabled={locked || graph.nodes.length >= 12}
                  onClick={() => add('agent')}
                >
                  <Bot size={16} />
                  {t('Agent')}
                </Button>
                <Button
                  variant='ghost'
                  size='sm'
                  disabled={locked || graph.nodes.length >= 12}
                  onClick={() => add('router')}
                >
                  <GitBranch size={16} />
                  {t('Intent router')}
                </Button>
                <Button
                  variant='ghost'
                  size='sm'
                  disabled={locked || graph.nodes.length >= 12}
                  onClick={() => add('join')}
                >
                  <GitMerge size={16} />
                  {t('Merge results')}
                </Button>
                <Button
                  variant='ghost'
                  disabled={locked || graph.nodes.length >= 12}
                  onClick={() => add('tool')}
                >
                  <Wrench size={18} />
                  {t('Tool')}
                </Button>
                <Button
                  variant='ghost'
                  disabled={locked || graph.nodes.length >= 12}
                  onClick={() => add('knowledge')}
                >
                  <BookOpen size={18} />
                  {t('Knowledge retrieval')}
                </Button>
                <Button
                  variant='ghost'
                  disabled={locked || graph.nodes.length >= 12}
                  onClick={() => add('review')}
                >
                  <UserRoundCheck size={18} />
                  {t('Human review')}
                </Button>
                <Button
                  variant='ghost'
                  render={<Link to='/agent-platform/library' target='_blank' />}
                >
                  <Library size={18} />
                  {t('Skills & MCP')}
                </Button>
                <Button
                  variant='outline'
                  size='sm'
                  disabled={locked || !agents.length || graph.nodes.length > 2}
                  onClick={() => {
                    const next = teamTemplate(agents, [
                      t('Research'),
                      t('Review risks'),
                      t('Synthesize the answer'),
                    ])
                    next.nodes = next.nodes.map((node) => ({
                      ...node,
                      name: t(node.name),
                    }))
                    change(next)
                  }}
                >
                  {t('Assemble a team')}
                </Button>
                <Button
                  variant='outline'
                  disabled={locked || graph.nodes.length > 2}
                  onClick={() => {
                    change({
                      ...textToolsTemplate,
                      nodes: textToolsTemplate.nodes.map((node) => ({
                        ...node,
                        name: t(node.name),
                      })),
                      edges: textToolsTemplate.edges.map((edge) => ({
                        ...edge,
                      })),
                    })
                    setSelected('')
                    setSettingsOpen(true)
                  }}
                >
                  <Wrench size={18} />
                  {t('Start with text tools')}
                </Button>
              </div>
              <GraphReadiness
                graph={graph}
                issues={graphIssues}
                onSelect={setSelected}
              />
            </>
          )}
          {view === 'edit' ? (
            <WorkflowCanvas
              graph={graph}
              selected={selected}
              onSelect={setSelected}
              onChange={locked ? undefined : change}
              onChangeEnd={draft.endGroup}
            />
          ) : (
            <>
              <div className='workflow-palette'>
                <NativeSelect
                  className='w-full'
                  aria-label={t('Run history')}
                  value={runID}
                  disabled={!historyItems.length && !runID}
                  onChange={(event) => {
                    setRunID(event.target.value)
                    setSelected('')
                    setSettingsOpen(true)
                  }}
                >
                  <NativeSelectOption value=''>
                    {history.isFetching
                      ? t('Loading...')
                      : executionPlaceholder}
                  </NativeSelectOption>
                  {historyItems.map((item) => (
                    <NativeSelectOption
                      key={item.id}
                      value={item.id}
                    >{`#${item.id} · ${t(statusKeys[item.status])}`}</NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              {saved &&
                (history.isError || history.fetchStatus === 'paused') && (
                  <ErrorState
                    title={t('Unable to load run history')}
                    onRetry={() => void history.refetch()}
                  />
                )}
              {executionCanvas}
            </>
          )}
          <p className='workflow-canvas-help'>
            {view === 'edit'
              ? t(
                  'Click Configure to edit a node. Click two connection points to link nodes, or manage connections in the panel. Scroll to move around the canvas.'
                )
              : t(
                  'This canvas follows the saved execution. Closing this page does not stop the task.'
                )}
          </p>
        </div>
        <aside
          className='workflow-inspector'
          hidden={!selected && !settingsOpen}
        >
          <Button
            variant='ghost'
            className='workflow-panel-close'
            onClick={() => {
              setSelected('')
              setSettingsOpen(false)
            }}
          >
            <X size={18} />
            {t('Close panel')}
          </Button>
          {view === 'run' && run ? (
            <WorkflowRunView
              run={run}
              selected={selected}
              onSelect={setSelected}
              busy={busy}
              reviewDisabled={!props.canWrite || lost}
              onCancel={() => setConfirm('cancel')}
              onReview={(nodeId, hash, decision) => {
                void operate(async (signal) => {
                  try {
                    await reviewWorkflow(
                      props.workspaceId,
                      run.id,
                      nodeId,
                      hash,
                      decision,
                      props.session,
                      signal
                    )
                    setNotice(t('Your decision was saved.'))
                  } finally {
                    void observation.refetch()
                    void history.refetch()
                  }
                }, 'The review was not confirmed. Refresh the run to check its latest decision before trying again.')
              }}
            />
          ) : (
            <>
              {selectedNode && view === 'edit' && (
                <WorkflowNodeEditor
                  key={selectedNode.id}
                  workspaceId={props.workspaceId}
                  session={props.session}
                  onAccessLost={() => setLost(true)}
                  node={selectedNode}
                  graph={graph}
                  agents={agents}
                  search={agentSearch}
                  onSearch={setAgentSearch}
                  searching={directory.isFetching}
                  onChange={change}
                  disabled={locked}
                />
              )}
              {!selectedNode && view === 'edit' && (
                <div className='workflow-editor-intro'>
                  <h3>{t('Build a team around your task')}</h3>
                  <p>
                    {t(
                      'Reuse published Agents, connect their results, and add routing where the work needs a decision.'
                    )}
                  </p>
                </div>
              )}
              <div
                className='workflow-task-form'
                hidden={
                  view === 'edit' ? Boolean(selectedNode) : Boolean(runID)
                }
              >
                <Field>
                  <FieldLabel htmlFor={taskFieldId}>
                    {t('Your question or task')}
                  </FieldLabel>
                  <Textarea
                    id={taskFieldId}
                    ref={taskField}
                    rows={4}
                    value={task}
                    disabled={locked}
                    aria-invalid={taskTooLarge}
                    aria-describedby={`${taskFieldId}-limit`}
                    placeholder={t('What should this team deliver?')}
                    onChange={(event) => setTask(event.target.value)}
                  />
                  <p
                    id={`${taskFieldId}-limit`}
                    className={
                      taskTooLarge
                        ? 'text-destructive text-xs'
                        : 'text-muted-foreground text-xs'
                    }
                  >
                    {t('Task input supports up to 12,000 UTF-8 bytes.')}
                  </p>
                  {view === 'run' &&
                    graph.nodes.some((node) => node.kind === 'tool') && (
                      <p className='text-muted-foreground text-xs'>
                        {t(
                          'Tool results share a 12,000-byte storage limit, including node status. Shorten the input for long pipelines.'
                        )}
                      </p>
                    )}
                </Field>
                <WalletBillingNote />
                {view === 'run' ? (
                  <Button
                    className='w-full'
                    disabled={
                      !props.canWrite ||
                      busy ||
                      planningActive ||
                      (uncertain !== 'run' &&
                        (locked || !runReady || !task.trim() || taskTooLarge))
                    }
                    onClick={() => void operate(start)}
                  >
                    <Play size={16} />
                    {uncertain === 'run'
                      ? t('Confirm task submission')
                      : t('Run workflow')}
                  </Button>
                ) : (
                  <div className='workflow-generator'>
                    <h4>{t('Let an Agent design the workflow')}</h4>
                    <Input
                      aria-label={t('Search published Agents')}
                      placeholder={t('Search published Agents')}
                      value={agentSearch}
                      disabled={locked}
                      onChange={(event) => {
                        setAgentSearch(event.target.value)
                        setPlanner('')
                      }}
                    />
                    {plannerDirectoryStatus}
                    <NativeSelect
                      aria-label={t('Planning Agent')}
                      className='w-full'
                      value={planner}
                      disabled={locked}
                      onChange={(event) => setPlanner(event.target.value)}
                    >
                      <NativeSelectOption value=''>
                        {t('Use the first available Agent')}
                      </NativeSelectOption>
                      {agents.map((agent) => (
                        <NativeSelectOption key={agent.id} value={agent.id}>
                          {agent.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    {planningBlocker && planningBlocker !== lifecycleNote && (
                      <div className='space-y-2'>
                        <p>{planningBlocker}</p>
                        {workerBlocker && <AgentRuntimeSettingsLink />}
                        {!workerBlocker && modelRecovery}
                      </div>
                    )}
                    {!planningBlocker && (
                      <p>
                        {t(
                          'Review and apply the proposal before saving and publishing.'
                        )}
                      </p>
                    )}
                    <Button
                      variant='outline'
                      className='w-full'
                      disabled={
                        !props.canWrite ||
                        busy ||
                        planningActive ||
                        proposal !== null ||
                        (uncertain !== 'plan' &&
                          (locked ||
                            !planningAgent ||
                            Boolean(planningBlocker) ||
                            !task.trim() ||
                            taskTooLarge))
                      }
                      onClick={() => void operate(generate)}
                    >
                      <Sparkles size={16} />
                      {uncertain === 'plan'
                        ? t('Confirm generation submission')
                        : t('Generate workflow')}
                    </Button>
                    {planningActive && (
                      <p role='status'>
                        {t('The Agent is designing your workflow…')}
                      </p>
                    )}
                    {planning.isError && (
                      <ErrorState
                        title={t('Unable to load execution')}
                        onRetry={() => void planning.refetch()}
                      />
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </aside>
      </div>
      {proposal && (
        <GenerationReview
          open={reviewOpen}
          onOpenChange={setReviewOpen}
          current={graph}
          proposed={proposal}
          agents={planningAgents.current}
          disabled={locked}
          onDiscard={() => {
            setProposal(null)
            setReviewOpen(false)
            setNotice('')
          }}
          onApply={() => {
            if (locked) return
            change(proposal)
            setProposal(null)
            setReviewOpen(false)
            setSelected('')
            setView('edit')
            setNotice(
              t('Proposal applied. Review your canvas, then save and publish.')
            )
          }}
        />
      )}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null)
        }}
        title={
          confirm === 'cancel'
            ? t('Stop this workflow?')
            : t('Discard unsaved workflow changes?')
        }
        desc={
          confirm === 'cancel'
            ? t(
                'Active nodes will stop safely. Completed usage remains charged.'
              )
            : t('Your saved version will be restored.')
        }
        handleConfirm={() => {
          if (confirm === 'discard') {
            draft.reset({
              name: saved?.name ?? t('New workflow'),
              graph: saved?.graph ?? {
                ...emptyGraph,
                nodes: emptyGraph.nodes.map((node) => ({
                  ...node,
                  name: t(node.name),
                })),
              },
            })
            setConfirm(null)
          } else if (run) {
            void operate(async (signal) => {
              await cancelWorkflow(
                props.workspaceId,
                run.id,
                props.session,
                signal
              )
              setConfirm(null)
              void observation.refetch()
            })
          }
        }}
        isLoading={busy}
      />
    </div>
  )
}
