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
import { Check, GitBranch, LoaderCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import {
  AGENT_JOURNEY_STEPS,
  type GraphNodeId,
} from '@/features/products/workbench-journey-data'

import { TeamAvatar } from './team-avatar'

const members: {
  id: GraphNodeId
  label: string
  role: string
  tone: string
}[] = [
  {
    id: 'research-supervisor',
    label: 'Team lead',
    role: 'Plan and coordinate',
    tone: 'ink',
  },
  {
    id: 'evidence',
    label: 'Researcher',
    role: 'Find reliable sources',
    tone: 'sage',
  },
  {
    id: 'product',
    label: 'Product specialist',
    role: 'Understand the workflow',
    tone: 'clay',
  },
  {
    id: 'analysis',
    label: 'Analyst',
    role: 'Compare the possibilities',
    tone: 'blue',
  },
  {
    id: 'writer',
    label: 'Writer',
    role: 'Turn findings into a brief',
    tone: 'ochre',
  },
  {
    id: 'review',
    label: 'Reviewer',
    role: 'Challenge and verify',
    tone: 'plum',
  },
]

export function TeamOffice(props: {
  step: number
  complete: boolean
  compact?: boolean
}) {
  const { t } = useTranslation()
  const active = AGENT_JOURNEY_STEPS[props.step].activeNodes
  return (
    <div
      className='team-office'
      data-compact={props.compact}
      aria-label={t('A team at work')}
    >
      <div className='office-routing'>
        <GitBranch aria-hidden='true' />
        <span>{t('Intent Router')}</span>
        <span className='office-route-target'>{t('Research Supervisor')}</span>
      </div>
      <div className='office-members'>
        {members.map((member, index) => {
          const working = !props.complete && active.includes(member.id)
          const done =
            props.complete ||
            AGENT_JOURNEY_STEPS.slice(0, props.step).some((step) =>
              step.activeNodes.includes(member.id)
            )
          let status = 'On standby'
          if (done) status = 'Ready to hand over'
          if (working) status = 'Working'
          return (
            <div
              key={member.id}
              className='office-member'
              data-active={working}
              data-member={index}
            >
              <div className='office-status'>
                {working && (
                  <LoaderCircle className='office-spinner' aria-hidden='true' />
                )}
                {!working && done && <Check aria-hidden='true' />}
                {t(status)}
              </div>
              <div className='office-desk'>
                <TeamAvatar tone={member.tone} className='office-avatar' />
                <div className='office-monitor'>
                  <span />
                  <span />
                  <span />
                </div>
              </div>
              <strong>{t(member.label)}</strong>
              <span className='office-role'>{t(member.role)}</span>
            </div>
          )
        })}
      </div>
      <div className='office-flow'>
        <span>{t('Route')}</span>
        <i />
        <span>{t('Parallel research')}</span>
        <i />
        <span>{t('Write & review')}</span>
        <i />
        <span>{t('Deliver')}</span>
      </div>
    </div>
  )
}
