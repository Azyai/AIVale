/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, buttonVariants } from '@/components/ui/button'

import { AgentHistory } from './agent-history'
import { WorkflowHistory } from './workflow-history'

export function BusinessRunHistory(props: { workspaceId: string }) {
  const { t } = useTranslation()
  const [source, setSource] = useState<'agents' | 'workflows'>('agents')
  return (
    <section className='min-w-0 space-y-6' aria-label={t('Run history')}>
      <div
        className='flex flex-wrap gap-2'
        role='group'
        aria-label={t('Execution source')}
      >
        <Button
          className='min-h-11'
          variant={source === 'agents' ? 'default' : 'outline'}
          aria-pressed={source === 'agents'}
          onClick={() => setSource('agents')}
        >
          {t('Agent runs')}
        </Button>
        <Button
          className='min-h-11'
          variant={source === 'workflows' ? 'default' : 'outline'}
          aria-pressed={source === 'workflows'}
          onClick={() => setSource('workflows')}
        >
          {t('Workflow runs')}
        </Button>
      </div>
      {source === 'agents' ? (
        <AgentHistory key={props.workspaceId} workspaceId={props.workspaceId} />
      ) : (
        <WorkflowHistory
          key={props.workspaceId}
          workspaceId={props.workspaceId}
        />
      )}
    </section>
  )
}

export function BusinessApprovals(props: { workspaceId: string }) {
  const { t } = useTranslation()
  return (
    <section className='min-w-0 space-y-6'>
      <p className='text-muted-foreground max-w-prose text-sm leading-relaxed'>
        {t(
          'Review content from workflows you started in this workspace. Approving continues the workflow; declining stops it.'
        )}
      </p>
      <WorkflowHistory
        key={props.workspaceId}
        workspaceId={props.workspaceId}
        reviewPending
      />
    </section>
  )
}

export function BusinessDispatch(props: { workspaceId: string }) {
  const { t } = useTranslation()
  return (
    <section className='min-w-0 space-y-8'>
      <div className='space-y-4'>
        <h2 className='text-xl font-semibold'>{t('Start work')}</h2>
        <p className='text-muted-foreground max-w-prose text-sm leading-relaxed'>
          {t(
            'Choose an Agent or workflow, review its published version and funding Key, then start the task in the workbench.'
          )}
        </p>
        <div className='flex flex-wrap gap-3'>
          <Link
            to='/agent-platform/w/$workspace_id/agents'
            params={{ workspace_id: props.workspaceId }}
            search={{
              page: 1,
              page_size: 20,
              sort: 'created_at:desc,id:desc',
              q: '',
            }}
            className={buttonVariants({ className: 'min-h-11' })}
          >
            {t('Choose an Agent')}
          </Link>
          <Link
            to='/agent-platform/w/$workspace_id/collaboration'
            params={{ workspace_id: props.workspaceId }}
            className={buttonVariants({
              variant: 'outline',
              className: 'min-h-11',
            })}
          >
            {t('Choose a workflow')}
          </Link>
        </div>
      </div>
      <div className='space-y-2 border-t pt-6'>
        <h3 className='font-medium'>{t('Scheduled and webhook triggers')}</h3>
        <p className='text-muted-foreground max-w-prose text-sm leading-relaxed'>
          {t(
            'Automatic triggers are not available yet. Start work manually and follow its progress in run history.'
          )}
        </p>
      </div>
    </section>
  )
}
