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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Download, ExternalLink, Plus } from 'lucide-react'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { z } from 'zod'

import { Button, buttonVariants } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { useWorkspaceWriteAttempt } from '@/features/agent-platform/hooks/use-workspace-write-attempt'
import { generateWorkspaceWriteKey } from '@/features/agent-platform/lib/workspace-write-fields'
import type { WorkspaceWriteSession } from '@/features/agent-platform/lib/workspace-write-transport'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'

import { saveDataset, uploadDatasetVersion } from '../api'
import {
  datasetUploadMaxBytes,
  type Dataset,
  type DatasetVersion,
} from '../schemas'

const exampleSchema = z.object({
  id: z.string().regex(/^[a-z]+$/),
  name: z.string().min(1).max(100),
  filename: z.string().regex(/^[a-z]+\.txt$/),
  source_url: z.string().regex(/^https:\/\/www\.gutenberg\.org\/ebooks\/\d+$/),
  size_bytes: z.number().int().positive().max(datasetUploadMaxBytes),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
})
type DatasetExample = z.infer<typeof exampleSchema>
type ImportAttempt = { createKey: string; uploadKey: string; dataset?: Dataset }

export function DatasetExamples(props: {
  workspaceId: string
  session: WorkspaceWriteSession
  canWrite: boolean
  onImported: (dataset: Dataset, version: DatasetVersion) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const queryClient = useQueryClient()
  const attempts = useRef(new Map<string, ImportAttempt>())
  const attempt = useWorkspaceWriteAttempt(props.session)
  const examples = useQuery({
    queryKey: ['dataset-examples'],
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const response = await fetch('/dataset-examples/manifest.json', {
        signal,
      })
      if (!response.ok) throw new Error(t('Unable to load example datasets'))
      return z
        .array(exampleSchema)
        .max(3)
        .parse(await response.json())
    },
  })
  const mutation = useMutation({
    mutationFn: async (example: DatasetExample) => {
      if (!props.canWrite) return
      const controller = attempt.begin()
      if (!controller) return
      let pending = attempts.current.get(example.id)
      if (!pending) {
        pending = {
          createKey: generateWorkspaceWriteKey('create'),
          uploadKey: generateWorkspaceWriteKey('create'),
        }
        attempts.current.set(example.id, pending)
      }
      try {
        const response = await fetch(`/dataset-examples/${example.filename}`, {
          signal: controller.signal,
        })
        if (!response.ok) {
          throw new Error(t('Unable to load the example text file'))
        }
        const bytes = await response.arrayBuffer()
        if (bytes.byteLength !== example.size_bytes) {
          throw new Error(
            t(
              'The example file failed its integrity check. Refresh and try again.'
            )
          )
        }
        const digest = await crypto.subtle.digest('SHA-256', bytes)
        const hash = Array.from(new Uint8Array(digest), (value) =>
          value.toString(16).padStart(2, '0')
        ).join('')
        if (hash !== example.sha256) {
          throw new Error(
            t(
              'The example file failed its integrity check. Refresh and try again.'
            )
          )
        }
        if (!attempt.current(controller)) return
        if (!pending.dataset) {
          pending.dataset = await saveDataset({
            workspaceId: props.workspaceId,
            values: {
              name: example.name,
              description: `Project Gutenberg · ${example.source_url}\nPublic domain in the USA. Original source and full Project Gutenberg License retained.`,
              purpose: 'general',
            },
            key: pending.createKey,
            session: props.session,
            signal: controller.signal,
          })
        }
        const version = await uploadDatasetVersion({
          workspaceId: props.workspaceId,
          datasetId: pending.dataset.id,
          revision: pending.dataset.revision,
          file: new File([bytes], example.filename, { type: 'text/plain' }),
          key: pending.uploadKey,
          session: props.session,
          signal: controller.signal,
          onProgress: () => undefined,
        })
        if (!attempt.current(controller)) return
        return { dataset: pending.dataset, version, exampleId: example.id }
      } finally {
        attempt.finish(controller)
      }
    },
    onSuccess: (result) => {
      if (!result) return
      attempts.current.delete(result.exampleId)
      toast.success(t('Example dataset imported'))
      props.onImported(result.dataset, result.version)
    },
    onError: (error) => {
      void queryClient.invalidateQueries({
        queryKey: ['datasets', props.session.userId, props.session.sessionId],
      })
      handleServerError(error, t('Unable to import the example dataset'))
    },
  })

  return (
    <Collapsible defaultOpen className='border-t pt-5'>
      <CollapsibleTrigger className='group flex min-h-11 w-full items-center justify-between gap-4 text-start font-medium'>
        {t('Public text examples')}
        <ChevronDown
          className='size-4 transition-transform group-data-panel-open:rotate-180 motion-reduce:transition-none'
          aria-hidden='true'
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <p className='text-muted-foreground mt-1 max-w-3xl text-sm leading-relaxed'>
          {t(
            'Three small, original UTF-8 text files. Import one to create a real dataset version in this workspace.'
          )}
        </p>
        <p className='text-muted-foreground mt-2 max-w-3xl text-xs leading-relaxed'>
          {t(
            'These eBooks are for the use of anyone anywhere in the United States and most other parts of the world at no cost and with almost no restrictions whatsoever. You may copy them, give them away or re-use them under the terms of the Project Gutenberg License included with each eBook. Outside the United States, check local law before use.'
          )}{' '}
          <a
            className='text-primary underline underline-offset-4'
            href='https://www.gutenberg.org/policy/license.html'
            target='_blank'
            rel='noopener noreferrer'
          >
            {t('Source license')}
          </a>
        </p>
        {examples.isPending && (
          <p role='status' className='py-4 text-sm'>
            {t('Loading...')}
          </p>
        )}
        {examples.isError && (
          <div
            role='alert'
            className='flex flex-wrap items-center gap-3 py-4 text-sm'
          >
            <span>{t('Unable to load example datasets')}</span>
            <Button variant='outline' onClick={() => void examples.refetch()}>
              {t('Retry')}
            </Button>
          </div>
        )}
        <ul className='mt-4 divide-y'>
          {examples.data?.map((example) => (
            <li
              key={example.id}
              className='flex min-w-0 flex-wrap items-center justify-between gap-3 py-4'
            >
              <div className='min-w-0 flex-1 basis-48'>
                <p className='text-sm font-medium wrap-anywhere'>
                  {example.name}
                </p>
                <div className='text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs'>
                  <span>
                    {formatNumber(example.size_bytes / 1024, locale)} KiB · TXT
                  </span>
                  <a
                    className='inline-flex min-h-8 items-center gap-1 underline underline-offset-4'
                    href={example.source_url}
                    target='_blank'
                    rel='noopener noreferrer'
                  >
                    Project Gutenberg
                    <ExternalLink className='size-3' aria-hidden='true' />
                  </a>
                </div>
              </div>
              <div className='flex flex-wrap gap-2'>
                <a
                  className={buttonVariants({
                    variant: 'outline',
                    className: 'min-h-11',
                  })}
                  href={`/dataset-examples/${example.filename}`}
                  download={example.filename}
                  aria-label={t('Download {{name}}', { name: example.name })}
                >
                  <Download aria-hidden='true' />
                  {t('Download')}
                </a>
                <Button
                  className='min-h-11'
                  variant='secondary'
                  disabled={!props.canWrite || mutation.isPending}
                  onClick={() => mutation.mutate(example)}
                  aria-label={t('Import {{name}} into this workspace', {
                    name: example.name,
                  })}
                >
                  <Plus aria-hidden='true' />
                  {t(
                    mutation.isPending && mutation.variables?.id === example.id
                      ? 'Importing...'
                      : 'Import into workspace'
                  )}
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {mutation.isError && (
          <p role='alert' className='text-destructive mt-3 text-sm'>
            {t(
              'Import failed. Try the same example again to continue without creating another dataset. Any dataset already created remains in the list.'
            )}
          </p>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}
