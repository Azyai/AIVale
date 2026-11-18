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
import { useMutation } from '@tanstack/react-query'
import { Upload } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from '@/components/ui/progress'
import { useWorkspaceWriteAttempt } from '@/features/agent-platform/hooks/use-workspace-write-attempt'
import { generateWorkspaceWriteKey } from '@/features/agent-platform/lib/workspace-write-fields'
import type { WorkspaceWriteSession } from '@/features/agent-platform/lib/workspace-write-transport'
import { handleServerError } from '@/lib/handle-server-error'

import { DatasetApiError, uploadDatasetVersion } from '../api'
import { datasetFileError, type DatasetVersion } from '../schemas'

export function DatasetUpload(props: {
  workspaceId: string
  datasetId: string
  revision: number
  session: WorkspaceWriteSession
  canWrite: boolean
  onUploaded: (version: DatasetVersion) => void
  onRevisionConflict?: () => void
}) {
  const { t } = useTranslation()
  const inputId = useId()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File>()
  const [validation, setValidation] = useState<string>()
  const [progress, setProgress] = useState(0)
  const attempt = useWorkspaceWriteAttempt(props.session)
  const retryKey = useRef<{ file: File; revision: number; key: string }>(null)
  const mutation = useMutation({
    mutationFn: async (selected: File) => {
      const controller = attempt.begin()
      if (!controller || !props.canWrite) return
      if (retryKey.current?.file !== selected) {
        retryKey.current = {
          file: selected,
          revision: props.revision,
          key: generateWorkspaceWriteKey('create'),
        }
      }
      setProgress(0)
      try {
        const version = await uploadDatasetVersion({
          ...props,
          revision: retryKey.current.revision,
          file: selected,
          key: retryKey.current.key,
          signal: controller.signal,
          onProgress: (value) => {
            if (attempt.current(controller)) setProgress(value)
          },
        })
        if (attempt.current(controller)) return version
      } finally {
        attempt.finish(controller)
      }
    },
    onSuccess: (version) => {
      if (!version) return
      retryKey.current = null
      setFile(undefined)
      if (input.current) input.current.value = ''
      toast.success(t('Dataset version uploaded'))
      props.onUploaded(version)
    },
    onError: (error) => {
      if (
        error instanceof DatasetApiError &&
        error.code === 'DS_REVISION_CONFLICT'
      ) {
        retryKey.current = null
        props.onRevisionConflict?.()
      }
      handleServerError(error, t('Unable to upload the dataset file'))
    },
  })
  const submit = () => {
    if (!file || !props.canWrite) return
    const error = datasetFileError(file)
    setValidation(error)
    if (!error) mutation.mutate(file)
  }
  return (
    <section
      className='bg-muted/30 space-y-4 rounded-xl border p-4'
      aria-label={t('Upload a dataset version')}
    >
      <Field data-invalid={Boolean(validation)}>
        <FieldLabel htmlFor={inputId}>
          {t('Upload a dataset version')}
        </FieldLabel>
        <FieldDescription>
          {t(
            'One UTF-8 CSV, JSONL, TXT, or MD file, up to 2 MiB. Existing versions stay unchanged.'
          )}
        </FieldDescription>
        <Input
          ref={input}
          id={inputId}
          type='file'
          accept='.csv,.jsonl,.txt,.md'
          disabled={mutation.isPending || !props.canWrite}
          aria-invalid={Boolean(validation)}
          className='h-auto py-2'
          onChange={(event) => {
            const selected = event.currentTarget.files?.[0]
            setFile(selected)
            setValidation(selected ? datasetFileError(selected) : undefined)
            retryKey.current = null
            mutation.reset()
          }}
        />
        <FieldError>{validation && t(validation)}</FieldError>
      </Field>
      {mutation.isPending && (
        <Progress value={progress} aria-label={t('Upload progress')}>
          <ProgressLabel>
            {t(progress === 100 ? 'Validating file...' : 'Uploading...')}
          </ProgressLabel>
          <ProgressValue />
        </Progress>
      )}
      {mutation.isError && (
        <p role='alert' className='text-destructive text-sm'>
          {t(
            'Upload failed. The selected file is kept; retry to upload the same version safely.'
          )}
        </p>
      )}
      {!props.canWrite && (
        <p className='text-muted-foreground text-sm'>
          {t('Editing requires write access to an active workspace.')}
        </p>
      )}
      <Button
        onClick={submit}
        disabled={
          !file || Boolean(validation) || mutation.isPending || !props.canWrite
        }
      >
        <Upload aria-hidden='true' />
        {t(mutation.isError ? 'Retry upload' : 'Upload version')}
      </Button>
    </section>
  )
}
