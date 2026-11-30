import { ArrowUp, BookOpen, ChevronRight, FileText, Square } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from '@/components/ai-elements/conversation'
import { Message, MessageContent } from '@/components/ai-elements/message'
import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Markdown } from '@/components/ui/markdown'
import { Textarea } from '@/components/ui/textarea'
import { AgentModelField } from '@/features/agent-platform/agents/components/model-field'
import { useWorkspaceWriteAttempt } from '@/features/agent-platform/hooks/use-workspace-write-attempt'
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
import { randomUUID } from '@/lib/random-id'

import { listKnowledgeDocuments, searchKnowledge } from '../api'
import { knowledgeErrorMessage } from '../error-message'
import {
  knowledgeAccessDenied,
  useKnowledgeQuery,
  type KnowledgeScope,
} from '../queries'
import type { KnowledgeBase } from '../schemas'
import {
  KnowledgeChatInputError,
  knowledgeChatQuery,
  prepareKnowledgeChat,
  type KnowledgeChatPlan,
} from './input'
import { KnowledgeChatSources } from './sources'
import { KnowledgeAnswerError, streamKnowledgeAnswer } from './stream'

type ChatTurn = {
  id: string
  question: string
  model: string
  plan?: KnowledgeChatPlan
  retrievalDegraded?: boolean
  answer: string
  state: 'retrieving' | 'streaming' | 'empty' | 'finished' | 'stopped' | 'error'
  error?: string
}
export type KnowledgeChatProps = {
  scope: KnowledgeScope
  base: KnowledgeBase
  onManageSources: () => void
  onBusyChange?: (busy: boolean) => void
}
export function KnowledgeChat(props: KnowledgeChatProps) {
  const { t } = useTranslation()
  if (!props.scope.canWrite) {
    return (
      <p role='status'>
        {t(
          'Knowledge conversation requires permission to use knowledge content.'
        )}
      </p>
    )
  }
  return <KnowledgeConversation {...props} />
}
function KnowledgeConversation(props: KnowledgeChatProps) {
  const { t } = useTranslation()
  const id = useId()
  const [model, setModel] = useState('')
  const [input, setInput] = useState('')
  const [turns, setTurns] = useState<ChatTurn[]>([])
  const [busy, setBusy] = useState(false)
  const [validation, setValidation] = useState('')
  const questionRef = useRef<HTMLTextAreaElement>(null)
  const documents = useKnowledgeQuery(
    props.scope,
    ['documents', props.base.id],
    (signal) =>
      listKnowledgeDocuments(props.scope.workspaceId, props.base.id, signal),
    turns.length === 0
  )
  const active = useRef<{ controller: AbortController; id: string } | null>(
    null
  )
  const attempt = useWorkspaceWriteAttempt(props.scope.session)
  const authorized = useRef(false)
  authorized.current = props.scope.enabled && props.scope.canWrite
  const onBusyChange = props.onBusyChange
  useEffect(() => {
    onBusyChange?.(busy)
  }, [busy, onBusyChange])
  useEffect(() => () => onBusyChange?.(false), [onBusyChange])
  const patch = (turnId: string, changes: Partial<ChatTurn>) =>
    setTurns((previous) =>
      previous.map((turn) =>
        turn.id === turnId ? { ...turn, ...changes } : turn
      )
    )
  const hasSources = props.base.chunk_count > 0
  const maySend = authorized.current && hasSources && !!model
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (active.current || busy || !maySend || !input.trim()) return
    const question = input.trim()
    const history = turns.flatMap((turn) =>
      turn.state === 'finished'
        ? [{ question: turn.question, answer: turn.answer }]
        : []
    )
    let query: string
    try {
      query = knowledgeChatQuery(question, history)
    } catch {
      setValidation('Keep your question within 2,000 UTF-8 bytes.')
      return
    }
    const controller = attempt.begin()
    if (!controller) return
    const turnId = randomUUID()
    active.current = { controller, id: turnId }
    setBusy(true)
    setValidation('')
    setInput('')
    setTurns((previous) => [
      ...previous,
      { id: turnId, question, model, answer: '', state: 'retrieving' },
    ])
    let submitted = false
    try {
      const result = await searchKnowledge(
        props.scope.workspaceId,
        props.base.id,
        query,
        4,
        props.scope.session,
        controller.signal
      )
      if (!attempt.current(controller)) return
      if (!authorized.current) {
        patch(turnId, { state: 'stopped' })
        setInput(question)
        return
      }
      if (!result.hits.length) {
        patch(turnId, {
          state: 'empty',
          retrievalDegraded: result.retrieval_degraded,
        })
        return
      }
      const plan = prepareKnowledgeChat(question, query, result.hits, history)
      patch(turnId, {
        plan,
        state: 'streaming',
        retrievalDegraded: result.retrieval_degraded,
      })
      submitted = true
      const answer = await streamKnowledgeAnswer({
        workspaceId: props.scope.workspaceId,
        baseId: props.base.id,
        model,
        input: String(plan.input.text),
        session: props.scope.session,
        signal: controller.signal,
        onText: (answer) => {
          if (attempt.current(controller)) patch(turnId, { answer })
        },
      })
      if (attempt.current(controller)) {
        patch(turnId, { answer, state: 'finished' })
      }
    } catch (error) {
      if (!attempt.current(controller)) return
      if (
        knowledgeAccessDenied(error) ||
        (error instanceof KnowledgeAnswerError && error.accessDenied)
      ) {
        props.scope.onDenied()
      }
      let message = submitted
        ? 'The answer was interrupted. Partial content may be incomplete; incurred usage is retained. No request was retried.'
        : knowledgeErrorMessage(error)
      if (
        error instanceof KnowledgeChatInputError ||
        (error instanceof KnowledgeAnswerError && error.status === 413)
      ) {
        message =
          'The retrieved sources exceed the input limit. Use smaller document chunks before asking again.'
      }
      if (error instanceof KnowledgeAnswerError && !error.accessDenied) {
        if (error.insufficientBalance) {
          message =
            'Your personal wallet balance is insufficient. Top up your wallet and try again.'
        } else if (error.status === 403) {
          message =
            'Your account cannot use the selected model. Choose another model or check your account permissions.'
        }
      }
      patch(turnId, { state: 'error', error: message })
    } finally {
      if (active.current?.controller === controller) {
        active.current = null
        setBusy(false)
      }
      attempt.finish(controller)
    }
  }
  function stop() {
    const current = active.current
    if (!current) return
    current.controller.abort()
    patch(current.id, { state: 'stopped' })
    active.current = null
    setBusy(false)
  }
  return (
    <section
      className='knowledge-chat'
      aria-label={t('Knowledge conversation')}
    >
      <Conversation
        className='knowledge-chat-conversation'
        aria-label={t('Knowledge messages')}
        initial='instant'
        resize='instant'
      >
        <ConversationContent className='knowledge-chat-messages'>
          {!turns.length && (
            <ConversationEmptyState
              className='knowledge-chat-empty'
              icon={<BookOpen aria-hidden='true' className='size-8' />}
              title={t('Find answers in your documents')}
            >
              <div className='knowledge-chat-emblem'>
                <BookOpen aria-hidden='true' />
              </div>
              <h2>{t('Find answers in your documents')}</h2>
              {hasSources ? (
                <>
                  <p>
                    {t(
                      'Use a term or section heading from your documents to find relevant passages.'
                    )}
                  </p>
                  <div className='knowledge-chat-document-preview'>
                    {documents.data && props.scope.enabled && (
                      <ul aria-label={t('Source documents')}>
                        {documents.data.items.slice(0, 3).map((document) => (
                          <li key={document.id} title={document.name}>
                            <FileText aria-hidden='true' />
                            <span>{document.name}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <Button
                      type='button'
                      variant='link'
                      onClick={props.onManageSources}
                    >
                      {t('View all {{count}} documents', {
                        count: props.base.document_count,
                      })}
                      <ChevronRight aria-hidden='true' />
                    </Button>
                  </div>
                </>
              ) : (
                <Button
                  type='button'
                  className='mt-5'
                  disabled={!props.scope.enabled}
                  onClick={props.onManageSources}
                >
                  {t('Add source documents')}
                </Button>
              )}
            </ConversationEmptyState>
          )}
          {props.scope.enabled &&
            turns.map((turn) => (
              <article key={turn.id} className='knowledge-chat-turn'>
                <Message from='user'>
                  <MessageContent className='knowledge-chat-question'>
                    <p className='[overflow-wrap:anywhere] whitespace-pre-wrap'>
                      {turn.question}
                    </p>
                  </MessageContent>
                </Message>
                <div className='knowledge-chat-answer'>
                  <div className='knowledge-chat-answer-heading'>
                    <BookOpen aria-hidden='true' />
                    <span>{t('Knowledge answer')}</span>
                    <small>{turn.model}</small>
                  </div>
                  {turn.state === 'retrieving' && (
                    <p role='status'>{t('Searching source documents...')}</p>
                  )}
                  {turn.state === 'empty' && (
                    <p role='status'>
                      {t(
                        'No supporting sources were found. No model request was sent. Try a more specific question or add documents.'
                      )}
                    </p>
                  )}
                  {turn.retrievalDegraded && (
                    <p className='knowledge-chat-notice'>
                      {t(
                        'Semantic retrieval is temporarily unavailable. Showing keyword results.'
                      )}
                    </p>
                  )}
                  {!!turn.plan?.omittedHistory && (
                    <p className='knowledge-chat-notice'>
                      {t(
                        'Earlier conversation turns were omitted to fit the input limit. Current source excerpts remain complete.'
                      )}
                    </p>
                  )}
                  {turn.state === 'streaming' && (
                    <p role='status'>{t('Generating answer…')}</p>
                  )}
                  {turn.answer && (
                    <Message from='assistant'>
                      <MessageContent
                        variant='flat'
                        className='w-full min-w-0 [overflow-wrap:anywhere]'
                      >
                        <Markdown breaks>{turn.answer}</Markdown>
                      </MessageContent>
                    </Message>
                  )}
                  {turn.state === 'stopped' && (
                    <p role='status'>
                      {t(
                        'Generation stopped. Already incurred usage is retained.'
                      )}
                    </p>
                  )}
                  {turn.error && (
                    <p role='alert' className='text-destructive'>
                      {t(turn.error)}
                    </p>
                  )}
                  {(turn.state === 'empty' || turn.state === 'error') && (
                    <div className='mt-3 flex flex-wrap gap-2'>
                      <Button
                        type='button'
                        size='sm'
                        variant='outline'
                        disabled={busy || !hasSources || !!input.trim()}
                        onClick={() => {
                          setInput(turn.question)
                          setValidation('')
                          questionRef.current?.focus()
                        }}
                      >
                        {t('Edit question')}
                      </Button>
                      {turn.state === 'empty' && (
                        <Button
                          type='button'
                          size='sm'
                          variant='ghost'
                          onClick={props.onManageSources}
                        >
                          {t('Manage sources')}
                        </Button>
                      )}
                    </div>
                  )}
                  {turn.plan && (
                    <KnowledgeChatSources sources={turn.plan.sources} />
                  )}
                  {turn.answer && (
                    <CopyButton value={turn.answer} variant='ghost' size='sm' />
                  )}
                </div>
              </article>
            ))}
        </ConversationContent>
        <ConversationScrollButton aria-label={t('Scroll to latest answer')} />
      </Conversation>
      <form
        className='knowledge-chat-composer'
        onSubmit={(event) => void send(event)}
      >
        <div className='knowledge-chat-composer-context'>
          <BookOpen aria-hidden='true' />
          <span title={props.base.name}>{props.base.name}</span>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            onClick={props.onManageSources}
          >
            {t('Manage sources')}
            <ChevronRight aria-hidden='true' />
          </Button>
        </div>
        <Field>
          <FieldLabel htmlFor={`${id}-question`} className='sr-only'>
            {t('Ask a question about your documents')}
          </FieldLabel>
          <Textarea
            ref={questionRef}
            id={`${id}-question`}
            value={input}
            onChange={(event) => {
              setInput(event.target.value)
              setValidation('')
            }}
            disabled={busy || !props.scope.enabled || !hasSources}
            placeholder={t('Ask a question, then follow up on the answer...')}
            aria-invalid={!!validation}
            aria-describedby={
              props.scope.enabled && (!hasSources || !model)
                ? `${id}-readiness`
                : undefined
            }
            rows={2}
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing &&
                maySend &&
                !busy
              ) {
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }
            }}
          />
        </Field>
        {validation && <p role='alert'>{t(validation)}</p>}
        {props.scope.enabled && (!hasSources || !model) && (
          <p
            id={`${id}-readiness`}
            className='knowledge-hint px-2'
            role='status'
          >
            {hasSources
              ? t('Choose a model to send your question.')
              : t('Import a source document to start asking questions.')}
          </p>
        )}
        <div className='knowledge-chat-composer-actions'>
          <div className='knowledge-chat-model-field'>
            <AgentModelField
              compact
              purpose='knowledge'
              workspaceId={props.scope.workspaceId}
              session={props.scope.session}
              value={model}
              verified={props.scope.enabled && hasSources}
              disabled={busy || !props.scope.enabled || !hasSources}
              invalid={false}
              onChange={setModel}
              onAccessLost={props.scope.onDenied}
            />
          </div>
          {busy ? (
            <Button type='button' variant='outline' onClick={stop}>
              <Square aria-hidden='true' className='size-4' />
              {t('Stop generating')}
            </Button>
          ) : (
            <Button
              type='submit'
              className='knowledge-chat-send'
              aria-label={t('Send question')}
              aria-describedby={
                props.scope.enabled && (!hasSources || !model)
                  ? `${id}-readiness`
                  : undefined
              }
              disabled={!maySend || !input.trim()}
            >
              <ArrowUp aria-hidden='true' className='size-5' />
            </Button>
          )}
        </div>
      </form>
      <p className='knowledge-chat-footnote'>
        <span>{t('Model usage is charged to your personal wallet.')}</span>
        <span>{t('Enter to send · Shift + Enter for a new line')}</span>
      </p>
    </section>
  )
}
