import { randomUUID } from '@/lib/random-id'
import { Bot, Check, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Combobox } from '@/components/ui/combobox'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { formatQuotaWithCurrency } from '@/lib/currency'

import { AgentModelField } from '../agents/components/model-field'
import type { AgentSummary } from '../agents/schemas'
import type { WorkspaceWriteSession } from '../lib/workspace-write-transport'
import { useResources } from '../library/queries'
import type { WorkflowGraph, WorkflowNode } from './api'
import { WorkflowInputMapping } from './input-mapping'
import { WorkflowKnowledgeField } from './knowledge-field'

export function WorkflowNodeEditor(props: {
  node: WorkflowNode
  graph: WorkflowGraph
  agents: AgentSummary[]
  search: string
  onSearch: (value: string) => void
  searching: boolean
  onChange: (graph: WorkflowGraph, group?: string) => void
  disabled: boolean
  workspaceId: string
  session: WorkspaceWriteSession
  onAccessLost: () => void
}) {
  const { t } = useTranslation()
  const [resourceSearch, setResourceSearch] = useState('')
  const catalog = useResources({
    workspaceId: props.workspaceId,
    scope: 'available',
    kind: props.node.kind === 'tool' ? 'tool' : 'skill',
    q: resourceSearch.trim(),
  })
  const resourcesReady = catalog.isSuccess && catalog.isFetchedAfterMount
  const resources = resourcesReady ? (catalog.data ?? []) : []
  const [pane, setPane] = useState<'settings' | 'connections' | 'skills'>(
    'settings'
  )
  const update = (changes: Partial<WorkflowNode>) =>
    props.onChange(
      {
        ...props.graph,
        nodes: props.graph.nodes.map((node) =>
          node.id === props.node.id ? { ...node, ...changes } : node
        ),
      },
      `node:${props.node.id}:${Object.keys(changes).join(',')}`
    )
  return (
    <div className='space-y-5'>
      {!resourcesReady && !catalog.isError && (
        <LoadingState inline size='sm' message={t('Loading resources...')} />
      )}
      {catalog.isError && (
        <ErrorState
          className='min-h-0'
          title={t('Unable to load resources')}
          onRetry={() => {
            void catalog.refetch()
          }}
        />
      )}
      <div className='flex items-center justify-between gap-3'>
        <h3 className='font-semibold'>{t('Node settings')}</h3>
        {!['start', 'output'].includes(props.node.kind) && (
          <Button
            variant='ghost'
            size='icon-sm'
            disabled={props.disabled}
            aria-label={t('Remove node')}
            onClick={() =>
              props.onChange({
                ...props.graph,
                nodes: props.graph.nodes.filter(
                  (node) => node.id !== props.node.id
                ),
                edges: props.graph.edges.filter(
                  (edge) =>
                    edge.source !== props.node.id &&
                    edge.target !== props.node.id
                ),
              })
            }
          >
            <Trash2 size={16} />
          </Button>
        )}
      </div>
      <div
        className='workflow-node-tabs'
        role='group'
        aria-label={t('Node sections')}
      >
        <Button
          variant={pane === 'settings' ? 'secondary' : 'ghost'}
          aria-pressed={pane === 'settings'}
          onClick={() => setPane('settings')}
        >
          {t('Configure')}
        </Button>
        <Button
          variant={pane === 'connections' ? 'secondary' : 'ghost'}
          aria-pressed={pane === 'connections'}
          onClick={() => setPane('connections')}
        >
          {t('Connections')}
        </Button>
        {['agent', 'router'].includes(props.node.kind) && (
          <Button
            variant={pane === 'skills' ? 'secondary' : 'ghost'}
            aria-pressed={pane === 'skills'}
            onClick={() => setPane('skills')}
          >
            {t('Skills')}
          </Button>
        )}
      </div>
      <Field>
        <FieldLabel htmlFor='workflow-node-name'>{t('Name')}</FieldLabel>
        <Input
          id='workflow-node-name'
          value={props.node.name}
          disabled={props.disabled}
          onChange={(event) => update({ name: event.target.value })}
        />
      </Field>
      {pane === 'settings' && props.node.kind === 'review' && (
        <section className='space-y-2 text-sm'>
          <h4 className='font-medium'>{t('Pause for a decision')}</h4>
          <p className='text-muted-foreground'>
            {t(
              'The person who started this task reviews the selected input. Approval passes it to the next nodes; declining stops the entire task.'
            )}
          </p>
          <p className='text-muted-foreground'>
            {t(
              'Waiting counts toward the workflow’s 30-minute limit. Other parallel branches may continue. This node uses no model quota.'
            )}
          </p>
        </section>
      )}
      {pane === 'settings' && ['agent', 'router'].includes(props.node.kind) && (
        <>
          <Field>
            <FieldLabel htmlFor='workflow-node-agent'>
              {t('Published Agent')}
            </FieldLabel>
            <Input
              id='workflow-node-agent'
              placeholder={t('Search published Agents')}
              value={props.search}
              onChange={(event) => props.onSearch(event.target.value)}
              disabled={props.disabled}
            />
            <div
              className='workflow-agent-options'
              role='group'
              aria-label={t('Choose an Agent')}
              aria-busy={props.searching}
            >
              {props.agents.map((agent) => (
                <Button
                  key={agent.id}
                  variant={
                    props.node.agent_id === agent.id ? 'secondary' : 'ghost'
                  }
                  className='workflow-agent-option'
                  disabled={props.disabled || props.searching}
                  aria-pressed={props.node.agent_id === agent.id}
                  onClick={() => {
                    if (agent.current_version_id) {
                      update({
                        agent_id: agent.id,
                        version_id: agent.current_version_id,
                      })
                    }
                  }}
                >
                  <Bot size={20} />
                  <span>
                    <strong>{agent.name}</strong>
                    <small>
                      {t('Published version')} · {agent.current_version_id}
                    </small>
                  </span>
                  {props.node.agent_id === agent.id && <Check size={18} />}
                </Button>
              ))}
              {!props.agents.length && (
                <p className='text-muted-foreground p-3 text-sm'>
                  {t(
                    props.searching ? 'Loading...' : 'No published Agents found'
                  )}
                </p>
              )}
            </div>
          </Field>
          <div className='space-y-2'>
            <AgentModelField
              workspaceId={props.workspaceId}
              session={props.session}
              value={props.node.model ?? ''}
              verified={!props.disabled}
              disabled={props.disabled}
              invalid={false}
              onChange={(value) => update({ model: value || undefined })}
              onAccessLost={props.onAccessLost}
            />
            <p className='text-muted-foreground text-xs'>
              {t(
                'Leave the model unset to follow the published Agent. A node model is frozen when the workflow is published.'
              )}
            </p>
            {props.node.model && (
              <Button
                variant='ghost'
                size='sm'
                disabled={props.disabled}
                onClick={() => update({ model: undefined })}
              >
                {t('Use the Agent model')}
              </Button>
            )}
          </div>
          <Field>
            <FieldLabel htmlFor='workflow-node-task'>
              {t('Task for this Agent')}
            </FieldLabel>
            <Textarea
              id='workflow-node-task'
              rows={5}
              value={props.node.task ?? ''}
              disabled={props.disabled}
              onChange={(event) => update({ task: event.target.value })}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor='workflow-node-budget'>
              {t('Node quota limit')}
            </FieldLabel>
            <Input
              id='workflow-node-budget'
              inputMode='numeric'
              value={props.node.budget_quota ?? ''}
              disabled={props.disabled}
              onChange={(event) => update({ budget_quota: event.target.value })}
            />
            <p className='text-muted-foreground text-xs'>
              {formatQuotaWithCurrency(Number(props.node.budget_quota) || 0)}
            </p>
          </Field>
        </>
      )}
      {pane === 'skills' && ['agent', 'router'].includes(props.node.kind) && (
        <section className='workflow-connections'>
          <h4 className='font-semibold'>{t('Attached Skills')}</h4>
          <p className='text-muted-foreground text-sm'>
            {t('Choose up to four reusable instructions for this node.')}
          </p>
          <Input
            aria-label={t('Search instruction Skills')}
            placeholder={t('Search by specialty or task')}
            value={resourceSearch}
            maxLength={32}
            onChange={(event) => setResourceSearch(event.target.value)}
            disabled={props.disabled}
          />
          <div className='workflow-skill-list'>
            {props.node.skills
              ?.filter((id) => !resources.some((item) => item.id === id))
              .map((id) => (
                <div key={id} className='workflow-skill-option'>
                  <span>
                    {t('Selected Skill')} · {id}
                  </span>
                  <Button
                    variant='ghost'
                    size='sm'
                    disabled={props.disabled}
                    onClick={() =>
                      update({
                        skills: props.node.skills?.filter(
                          (skillId) => skillId !== id
                        ),
                      })
                    }
                  >
                    {t('Remove')}
                  </Button>
                </div>
              ))}
            {resources
              .filter((item) => item.kind === 'skill')
              .map((skill) => (
                <label key={skill.id} className='workflow-skill-option'>
                  <Checkbox
                    checked={props.node.skills?.includes(skill.id) ?? false}
                    disabled={
                      props.disabled ||
                      !resourcesReady ||
                      ((props.node.skills?.length ?? 0) >= 4 &&
                        !props.node.skills?.includes(skill.id))
                    }
                    onCheckedChange={(checked) =>
                      update({
                        skills: checked
                          ? [...(props.node.skills ?? []), skill.id]
                          : (props.node.skills ?? []).filter(
                              (id) => id !== skill.id
                            ),
                      })
                    }
                  />
                  <span>
                    {t(skill.name)}
                    <small>{t(skill.description)}</small>
                    <small>
                      {t(
                        skill.origin === 'community' ? 'Community' : 'Official'
                      )}{' '}
                      ·{' '}
                      {t(skill.visibility === 'private' ? 'Private' : 'Public')}
                    </small>
                  </span>
                </label>
              ))}
          </div>
          {resourcesReady && catalog.hasNextPage && (
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={props.disabled || catalog.isFetchingNextPage}
              onClick={() => {
                void catalog.fetchNextPage()
              }}
            >
              {t('Load more')}
            </Button>
          )}
        </section>
      )}
      {pane === 'settings' && props.node.kind === 'tool' && (
        <>
          <Field>
            <FieldLabel htmlFor='workflow-tool'>{t('Tool')}</FieldLabel>
            <Input
              aria-label={t('Search tools')}
              placeholder={t('Search tools')}
              value={resourceSearch}
              maxLength={32}
              onChange={(event) => setResourceSearch(event.target.value)}
              disabled={props.disabled}
            />
            <Combobox
              id='workflow-tool'
              options={resources
                .filter((item) => item.kind === 'tool')
                .map((item) => ({
                  value: item.id,
                  label: `${t(item.name)} · ${t(item.origin === 'community' ? 'Community' : 'Official')} · ${t(item.visibility === 'private' ? 'Private' : 'Public')}`,
                }))}
              value={props.node.tool_id ?? ''}
              onValueChange={(value) => update({ tool_id: value ?? undefined })}
              disabled={props.disabled || !resourcesReady}
              placeholder={t('Choose a tool')}
              className='w-full'
            />
            {resourcesReady && catalog.hasNextPage && (
              <Button
                type='button'
                variant='outline'
                size='sm'
                disabled={props.disabled || catalog.isFetchingNextPage}
                onClick={() => {
                  void catalog.fetchNextPage()
                }}
              >
                {t('Load more')}
              </Button>
            )}
          </Field>
          <p className='text-muted-foreground text-sm'>
            {t(
              'Receives upstream text and returns transformed text. No model quota is used.'
            )}
          </p>
        </>
      )}
      {pane === 'settings' && props.node.kind === 'knowledge' && (
        <WorkflowKnowledgeField
          node={props.node}
          workspaceId={props.workspaceId}
          session={props.session}
          disabled={props.disabled}
          onAccessLost={props.onAccessLost}
          onChange={update}
        />
      )}
      {pane === 'settings' && props.node.kind === 'router' && (
        <div className='space-y-3'>
          <h4 className='text-sm font-medium'>{t('Routing branches')}</h4>
          <p className='text-muted-foreground text-sm'>
            {t(
              'The Agent chooses one or more connected branches. Unselected branches are skipped.'
            )}
          </p>
          {props.graph.edges
            .filter((edge) => edge.source === props.node.id)
            .map((edge) => (
              <Field key={edge.id}>
                <FieldLabel htmlFor={`branch-${edge.id}`}>
                  {
                    props.graph.nodes.find((node) => node.id === edge.target)
                      ?.name
                  }
                </FieldLabel>
                <Input
                  id={`branch-${edge.id}`}
                  value={edge.route ?? ''}
                  disabled={props.disabled}
                  onChange={(event) =>
                    props.onChange({
                      ...props.graph,
                      edges: props.graph.edges.map((item) =>
                        item.id === edge.id
                          ? { ...item, route: event.target.value }
                          : item
                      ),
                    })
                  }
                />
              </Field>
            ))}
        </div>
      )}
      {pane === 'settings' && props.node.kind === 'join' && (
        <p className='text-muted-foreground text-sm'>
          {t(
            'Waits for all selected upstream branches, then combines their results.'
          )}
        </p>
      )}
      {pane === 'settings' && props.node.kind !== 'start' && (
        <WorkflowInputMapping
          key={props.node.id}
          node={props.node}
          graph={props.graph}
          disabled={props.disabled}
          onChange={update}
        />
      )}
      {pane === 'connections' && (
        <section className='workflow-connections'>
          <h4 className='font-semibold'>{t('Connections')}</h4>
          <p className='text-muted-foreground text-sm'>
            {t('Choose the next node without dragging a connection.')}
          </p>
          {props.graph.edges
            .filter(
              (edge) =>
                edge.source === props.node.id || edge.target === props.node.id
            )
            .map((edge) => (
              <div key={edge.id} className='workflow-connection-row'>
                <span>
                  {
                    props.graph.nodes.find((node) => node.id === edge.source)
                      ?.name
                  }{' '}
                  →{' '}
                  {
                    props.graph.nodes.find((node) => node.id === edge.target)
                      ?.name
                  }
                </span>
                <Button
                  variant='ghost'
                  size='icon'
                  disabled={props.disabled}
                  aria-label={t('Remove connection')}
                  onClick={() =>
                    props.onChange({
                      ...props.graph,
                      edges: props.graph.edges.filter(
                        (item) => item.id !== edge.id
                      ),
                    })
                  }
                >
                  <Trash2 size={18} />
                </Button>
              </div>
            ))}
          {props.node.kind !== 'output' && (
            <NativeSelect
              aria-label={t('Connect to node')}
              value=''
              disabled={props.disabled || props.graph.edges.length >= 32}
              onChange={(event) => {
                if (!event.target.value) return
                props.onChange({
                  ...props.graph,
                  edges: [
                    ...props.graph.edges,
                    {
                      id: `edge_${randomUUID().slice(0, 8)}`,
                      source: props.node.id,
                      target: event.target.value,
                      ...(props.node.kind === 'router'
                        ? { route: event.target.value }
                        : {}),
                    },
                  ],
                })
              }}
            >
              <NativeSelectOption value=''>
                {t('Add a connection')}
              </NativeSelectOption>
              {props.graph.nodes
                .filter(
                  (node) =>
                    node.id !== props.node.id &&
                    node.kind !== 'start' &&
                    !props.graph.edges.some(
                      (edge) =>
                        edge.source === props.node.id && edge.target === node.id
                    )
                )
                .map((node) => (
                  <NativeSelectOption key={node.id} value={node.id}>
                    {node.name}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          )}
        </section>
      )}
    </div>
  )
}
