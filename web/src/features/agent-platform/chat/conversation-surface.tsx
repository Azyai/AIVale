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
import { Bot, GitBranch, Plus, Send } from 'lucide-react'
import {
  useEffect,
  useId,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'

import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from '@/components/ai-elements/conversation'
import { Message, MessageContent } from '@/components/ai-elements/message'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

import './conversation.css'

export function ConversationSurface(props: {
  name: string
  defaultAction?: ReactNode
  children: ReactNode
  empty: boolean
  composer: ReactNode
  busy: boolean
  onReset: () => void
  onProcessTarget: (target: HTMLDivElement | null) => void
  processRequest?: number
}) {
  const { t } = useTranslation()
  const [processOpen, setProcessOpen] = useState(false)
  const id = useId()
  useEffect(() => {
    if (props.processRequest) setProcessOpen(true)
  }, [props.processRequest])
  return (
    <section
      className='studio-conversation'
      aria-label={t('Conversation with {{name}}', { name: props.name })}
    >
      <header className='studio-conversation-toolbar'>
        <div className='studio-conversation-identity'>
          <span className='studio-conversation-avatar'>
            <Bot aria-hidden='true' className='size-5' />
          </span>
          <div>
            <h2>{props.name}</h2>
            <p>
              {t(
                'Each message runs independently without previous conversation context.'
              )}
            </p>
          </div>
        </div>
        <div className='flex flex-wrap gap-2'>
          {props.defaultAction}
          <Button
            variant='ghost'
            size='sm'
            disabled={props.busy || props.empty}
            onClick={() => {
              setProcessOpen(false)
              props.onReset()
            }}
          >
            <Plus aria-hidden='true' />
            {t('New conversation')}
          </Button>
          <Button
            variant='outline'
            size='sm'
            className='studio-process-toggle'
            aria-expanded={processOpen}
            aria-controls={id}
            onClick={() => setProcessOpen(!processOpen)}
          >
            <GitBranch aria-hidden='true' />
            {t('Execution process')}
          </Button>
        </div>
      </header>
      <div className='studio-conversation-body' data-process-open={processOpen}>
        <div className='studio-conversation-main'>
          <Conversation initial='instant' resize='instant'>
            <ConversationContent className='studio-conversation-messages'>
              {props.empty && (
                <div className='studio-conversation-welcome'>
                  <div className='studio-welcome-mark'>
                    <Bot aria-hidden='true' className='size-7' />
                  </div>
                  <h3>{t('What would you like to get done?')}</h3>
                  <p>
                    {t(
                      'Choose an Agent or workflow, describe your task, and follow the result here.'
                    )}
                  </p>
                </div>
              )}
              {props.children}
            </ConversationContent>
            <ConversationScrollButton />
          </Conversation>
          <div className='studio-conversation-composer'>{props.composer}</div>
        </div>
        <aside
          className='studio-conversation-process'
          id={id}
          aria-label={t('Execution process')}
        >
          <header>
            <GitBranch aria-hidden='true' className='size-4' />
            <h3>{t('Execution process')}</h3>
          </header>
          {props.empty && (
            <div className='studio-process-empty'>
              <p>{t('The process starts with your message.')}</p>
              <p>
                {t('Actual steps, routing and node results will appear here.')}
              </p>
            </div>
          )}
          <div ref={props.onProcessTarget} />
        </aside>
      </div>
    </section>
  )
}

export function ConversationComposer(props: {
  targetSelector: ReactNode
  value: string
  onChange: (value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  disabled: boolean
  sendDisabled: boolean
  recovering?: boolean
  onRecover?: () => void
  footer: ReactNode
  notice?: ReactNode
}) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <>
      {props.notice}
      <form className='studio-chat-input' onSubmit={props.onSubmit}>
        <label htmlFor={id} className='sr-only'>
          {t('Your question or task')}
        </label>
        <Textarea
          id={id}
          rows={3}
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          disabled={props.disabled}
          placeholder={t('Message your Agent or workflow…')}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing &&
              !props.sendDisabled &&
              !props.recovering
            ) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <div className='studio-chat-input-actions'>
          <div className='studio-chat-input-leading'>
            {props.targetSelector}
            <span>{t('Enter to send · Shift+Enter for a new line')}</span>
          </div>
          <Button
            type={props.recovering ? 'button' : 'submit'}
            disabled={props.sendDisabled}
            onClick={props.recovering ? props.onRecover : undefined}
            aria-label={t(
              props.recovering ? 'Recover original run' : 'Send task'
            )}
          >
            {props.recovering ? (
              t('Recover original run')
            ) : (
              <Send aria-hidden='true' className='size-4' />
            )}
          </Button>
        </div>
      </form>
      <div className='studio-chat-footer'>{props.footer}</div>
    </>
  )
}

export function ConversationQuestion(props: { text: string }) {
  return (
    <Message from='user'>
      <MessageContent className='[overflow-wrap:anywhere] whitespace-pre-wrap'>
        {props.text}
      </MessageContent>
    </Message>
  )
}
