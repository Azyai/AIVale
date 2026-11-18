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
import { MessageSquareText } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { useJourneyPlayback } from './use-workbench-playback'
import { JourneyArtifacts } from './workbench-journey-artifacts'
import {
  AGENT_JOURNEY_EXAMPLE,
  AGENT_JOURNEY_STEPS,
} from './workbench-journey-data'
import { JourneyStream } from './workbench-journey-stream'
import { JourneyRouterGraph } from './workbench-router-graph'

export function WorkbenchJourney() {
  const { t } = useTranslation()
  const playback = useJourneyPlayback()
  const current = AGENT_JOURNEY_STEPS[playback.state.step]
  return (
    <section
      ref={playback.sectionRef}
      id='agent-journey'
      aria-labelledby='agent-journey-heading'
      className='workbench-journey workbench-width'
    >
      <div className='journey-heading'>
        <div>
          <h2 id='agent-journey-heading'>
            {t('Intent first. The right team follows.')}
          </h2>
          <p>
            {t(
              'This illustration follows a coordinator and specialist Agents through parallel research, sequential writing and review.'
            )}
          </p>
        </div>
      </div>
      <div className='journey-workspace'>
        <div className='journey-question journey-single-question'>
          <MessageSquareText aria-hidden='true' />
          <blockquote>{t(AGENT_JOURNEY_EXAMPLE.questionKey)}</blockquote>
        </div>
        <JourneyRouterGraph
          state={playback.state}
          progress={playback.progress}
          active={playback.active}
        />
        <div className='journey-workspace-body journey-router-details'>
          <div className='journey-conversation'>
            <div className='journey-pane-heading'>
              <h3>{t('Agent collaboration')}</h3>
            </div>
            <JourneyStream
              key={playback.state.iteration}
              example={AGENT_JOURNEY_EXAMPLE}
              state={playback.state}
              progress={playback.progress}
              active={playback.active}
              onHistoryOpenChange={playback.onHistoryOpenChange}
            />
          </div>
          <JourneyArtifacts
            example={AGENT_JOURNEY_EXAMPLE}
            step={playback.state.step}
            progress={playback.progress}
          />
        </div>
        <div className='journey-footer'>
          <p role='status' aria-live='polite' aria-atomic='true'>
            {t(current.roleKey)}
            <span aria-hidden='true'> / </span>
            {t(current.titleKey)}
          </p>
        </div>
      </div>
    </section>
  )
}
