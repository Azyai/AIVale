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
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  AGENT_JOURNEY_EXAMPLE,
  AGENT_JOURNEY_STEPS,
  type JourneyExample,
} from './workbench-journey-data'

export type JourneyPlayback = {
  iteration: number
  step: number
  elapsed: number
  phase: 'process' | 'answer' | 'complete'
}
const TICK_MS = 80
const ANSWER_HOLD_MS = 14000
const LAST_STEP = AGENT_JOURNEY_STEPS.length - 1
function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}
export function journeyAnswerText(
  example: JourneyExample,
  translate: (key: string) => string
): string {
  return [
    `## ${translate(example.answer.titleKey)}`,
    translate(example.answer.summaryKey),
    ...example.answer.sections.map(
      (section) =>
        `### ${translate(section.titleKey)}\n\n${translate(section.bodyKey)}`
    ),
    translate(example.answer.cautionKey),
  ].join('\n\n')
}
function initialState(reduced: boolean): JourneyPlayback {
  return {
    iteration: 0,
    step: reduced ? LAST_STEP : 0,
    elapsed: 0,
    phase: reduced ? 'complete' : 'process',
  }
}
export function useJourneyPlayback() {
  const { t } = useTranslation()
  const [reduced, setReduced] = useState(prefersReducedMotion)
  const [state, setState] = useState<JourneyPlayback>(() =>
    initialState(prefersReducedMotion())
  )
  const [reading, setReading] = useState(false)
  const [inView, setInView] = useState(true)
  const [documentVisible, setDocumentVisible] = useState(
    () => document.visibilityState !== 'hidden'
  )
  const sectionRef = useRef<HTMLElement>(null)
  const answerDuration = useMemo(
    () =>
      Math.max(
        6500,
        Math.min(
          12000,
          [...journeyAnswerText(AGENT_JOURNEY_EXAMPLE, t)].length * 14
        )
      ),
    [t]
  )
  const active = !reduced && !reading && inView && documentVisible
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => {
      setReduced(media.matches)
      setState((value) => ({
        ...initialState(media.matches),
        iteration: value.iteration + 1,
      }))
      setReading(false)
    }
    const visibility = () =>
      setDocumentVisible(document.visibilityState !== 'hidden')
    media.addEventListener('change', change)
    document.addEventListener('visibilitychange', visibility)
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver(
            ([entry]) => setInView(entry.isIntersecting),
            { threshold: 0.08 }
          )
    if (sectionRef.current) observer?.observe(sectionRef.current)
    return () => {
      media.removeEventListener('change', change)
      document.removeEventListener('visibilitychange', visibility)
      observer?.disconnect()
    }
  }, [])
  useEffect(() => {
    if (!active) return
    const timer = setInterval(
      () =>
        setState((value) => {
          let duration = ANSWER_HOLD_MS
          if (value.phase === 'process') {
            duration = AGENT_JOURNEY_STEPS[value.step].durationMs
          } else if (value.phase === 'answer') duration = answerDuration
          const elapsed = value.elapsed + TICK_MS
          if (elapsed < duration) return { ...value, elapsed }
          if (value.phase === 'complete') {
            return { ...initialState(false), iteration: value.iteration + 1 }
          }
          if (value.phase === 'answer') {
            return { ...value, phase: 'complete', elapsed: 0 }
          }
          if (value.step === LAST_STEP - 1) {
            return { ...value, phase: 'answer', step: LAST_STEP, elapsed: 0 }
          }
          return { ...value, step: value.step + 1, elapsed: 0 }
        }),
      TICK_MS
    )
    return () => clearInterval(timer)
  }, [active, answerDuration])
  let progress = 1
  if (state.phase === 'process') {
    progress = Math.min(
      1,
      state.elapsed / (AGENT_JOURNEY_STEPS[state.step].durationMs - 700)
    )
  } else if (state.phase === 'answer') {
    progress = Math.min(1, state.elapsed / (answerDuration - 400))
  }
  return {
    state,
    sectionRef,
    active,
    progress,
    onHistoryOpenChange: setReading,
  }
}
