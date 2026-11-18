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
import {
  BrainCircuit,
  CheckCheck,
  ChevronDown,
  FilePenLine,
} from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
} from '@/components/ai-elements/reasoning'
import { Response } from '@/components/ai-elements/response'

import {
  journeyAnswerText,
  type JourneyPlayback,
} from './use-workbench-playback'
import {
  AGENT_JOURNEY_STEPS,
  type JourneyExample,
} from './workbench-journey-data'

function streamed(text: string, progress: number): string {
  const characters = [...text]
  return characters.slice(0, Math.ceil(characters.length * progress)).join('')
}

export function JourneyStream(props: {
  example: JourneyExample
  state: JourneyPlayback
  progress: number
  active: boolean
  onHistoryOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const feedRef = useRef<HTMLDivElement>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const followAnswer = useRef(true)
  const answerId = useId()
  const processing = props.state.phase === 'process'
  const open = processing || expanded
  const answer = useMemo(
    () => journeyAnswerText(props.example, t),
    [props.example, t]
  )
  const processText = useMemo(() => {
    const last = processing ? props.state.step : AGENT_JOURNEY_STEPS.length - 2
    const first = expanded ? 0 : Math.max(0, last - 1)
    return props.example.events
      .slice(first, last + 1)
      .map((event, index) => {
        const position = first + index
        const stage = AGENT_JOURNEY_STEPS[position]
        const parts = [
          t(event.bodyKey),
          ...(event.points ?? []).map((point) => `- ${t(point)}`),
        ]
        {
          const query = props.example.searches?.find(
            (search) => search.atStep === position
          )
          if (query) parts.unshift(`${t('Search query')}: ${t(query.queryKey)}`)
          const sources = props.example.sources.filter(
            (source) => source.atStep === position
          )
          parts.push(
            ...sources.map(
              (source) =>
                `${t('Reading')}: ${source.title}\n\n${t(source.noteKey)}`
            )
          )
        }
        const body = parts.join('\n\n')
        let visible = body
        if (event.parallel) {
          visible = [
            t(event.bodyKey),
            ...event.parallel.map((branch) => {
              const portion =
                processing && position === props.state.step
                  ? Math.min(1, props.progress / branch.finishAt)
                  : 1
              return `**${t(branch.roleKey)}**\n\n${streamed(t(branch.bodyKey), portion)}`
            }),
          ].join('\n\n')
        }
        if (processing && position === props.state.step && !event.parallel) {
          visible = streamed(body, props.progress)
        }
        return `**${t(stage.roleKey)} · ${t(event.titleKey)}**\n\n${visible}`
      })
      .join('\n\n---\n\n')
  }, [processing, props.state.step, props.progress, props.example, expanded, t])

  useEffect(() => {
    if (props.active && feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight
    }
  }, [processText, props.active])

  useEffect(() => {
    if (
      props.state.phase === 'answer' &&
      props.active &&
      followAnswer.current &&
      areaRef.current
    ) {
      areaRef.current.scrollTop = areaRef.current.scrollHeight
    }
  }, [props.state.phase, props.progress, props.active])

  return (
    <div
      ref={areaRef}
      className='journey-stream-area'
      onScroll={() => {
        const area = areaRef.current
        if (area) {
          followAnswer.current =
            area.scrollHeight - area.scrollTop - area.clientHeight < 24
        }
      }}
    >
      <Reasoning
        open={open}
        defaultOpen={false}
        isStreaming={processing}
        onOpenChange={(value) => {
          if (!processing) {
            setExpanded(value)
            props.onHistoryOpenChange(value)
          }
        }}
        className='journey-reasoning'
      >
        <ReasoningTrigger
          aria-label={
            processing ? t('Live process summary') : t('Show process summary')
          }
          aria-disabled={processing}
          className='journey-reasoning-trigger'
        >
          {processing ? (
            <BrainCircuit aria-hidden='true' />
          ) : (
            <CheckCheck aria-hidden='true' />
          )}
          <span>
            {processing
              ? t('Analyzing and researching')
              : t('Analysis complete · view process')}
          </span>
          <ChevronDown
            aria-hidden='true'
            className={open ? 'rotate-180' : ''}
          />
        </ReasoningTrigger>
        <div
          ref={feedRef}
          className='journey-process-window'
          data-expanded={expanded}
        >
          <div role='log' aria-label={t('Agent collaboration')} aria-live='off'>
            <ReasoningContent className='journey-reasoning-content'>
              {processText}
            </ReasoningContent>
          </div>
        </div>
      </Reasoning>
      {!processing && (
        <section
          className='journey-final-answer'
          role='region'
          aria-label={t('Final answer')}
          aria-busy={props.state.phase === 'answer'}
        >
          <div className='journey-final-label'>
            <FilePenLine aria-hidden='true' />
            <span>
              {props.state.phase === 'answer'
                ? t('Writing the answer')
                : t('Final answer')}
            </span>
          </div>
          <Response
            parserId={`workbench-answer-${answerId}`}
            final={props.state.phase === 'complete'}
            className='journey-response'
          >
            {streamed(answer, props.progress)}
          </Response>
          {props.state.phase === 'answer' && (
            <span className='journey-stream-cursor' aria-hidden='true' />
          )}
        </section>
      )}
    </div>
  )
}
