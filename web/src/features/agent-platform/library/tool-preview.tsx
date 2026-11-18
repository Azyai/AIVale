import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

import { useWorkspaceWriteAttempt } from '../hooks/use-workspace-write-attempt'
import { workspaceReadResponseSchema } from '../lib/workspace-read-transport'
import {
  sendWorkspaceWrite,
  workspaceWriteReceiptHeadersMatch,
} from '../lib/workspace-write-transport'
import { ResourceWriteError } from './api'
import type { StudioResource } from './catalog'

export function ToolPreview(props: {
  resource: StudioResource
  userId: number
  sessionId: string
}) {
  const { t } = useTranslation()
  const attempt = useWorkspaceWriteAttempt({
    userId: props.userId,
    sessionId: props.sessionId,
  })
  const [input, setInput] = useState('')
  const [output, setOutput] = useState<string>()
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  async function run() {
    const controller = attempt.begin()
    if (!controller) return
    setBusy(true)
    setError(false)
    setOutput(undefined)
    try {
      const response = await sendWorkspaceWrite({
        method: 'post',
        path: '/api/agent-platform/resources/preview',
        body: { tool_id: props.resource.id, input },
        session: { userId: props.userId, sessionId: props.sessionId },
        signal: controller.signal,
        makeError: (code, status) => new ResourceWriteError(code, status, []),
      })
      const parsed = workspaceReadResponseSchema(
        z.strictObject({ output: z.string().max(32768) })
      ).safeParse(response.data)
      if (
        response.status !== 200 ||
        !parsed.success ||
        !workspaceWriteReceiptHeadersMatch(
          response.headers,
          parsed.data.request_id
        )
      ) {
        throw new Error('Invalid response')
      }
      if (attempt.current(controller)) setOutput(parsed.data.data.output)
    } catch {
      if (attempt.current(controller)) setError(true)
    } finally {
      if (attempt.current(controller)) setBusy(false)
      attempt.finish(controller)
    }
  }
  return (
    <div className='resource-tool-preview'>
      <label htmlFor='resource-input'>{t('Input')}</label>
      <Textarea
        id='resource-input'
        rows={5}
        value={input}
        onChange={(event) => setInput(event.target.value)}
      />
      <Button
        disabled={busy || new TextEncoder().encode(input).length > 32768}
        onClick={() => void run()}
      >
        {t('Run tool')}
      </Button>
      {error && (
        <p role='alert'>
          {t(
            'Unable to process this input. Check the format and connection, then try again.'
          )}
        </p>
      )}
      {output !== undefined && (
        <>
          <label>{t('Output')}</label>
          <pre>{output || t('Empty output')}</pre>
          <CopyButton
            aria-label={t('Copy result')}
            value={output}
            size='default'
            variant='outline'
          >
            {t('Copy result')}
          </CopyButton>
        </>
      )}
    </div>
  )
}
