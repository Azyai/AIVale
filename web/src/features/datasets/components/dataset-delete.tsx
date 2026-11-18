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
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { useWorkspaceWriteAttempt } from '@/features/agent-platform/hooks/use-workspace-write-attempt'
import type { WorkspaceWriteSession } from '@/features/agent-platform/lib/workspace-write-transport'
import { handleServerError } from '@/lib/handle-server-error'

import { deleteDataset } from '../api'
import type { Dataset } from '../schemas'

export function DatasetDelete(props: {
  workspaceId: string
  dataset: Dataset
  session: WorkspaceWriteSession
  canWrite: boolean
  visible?: boolean
  onClose: () => void
  onDeleted: () => void
}) {
  const { t } = useTranslation()
  const attempt = useWorkspaceWriteAttempt(props.session)
  const mutation = useMutation({
    mutationFn: async () => {
      const controller = attempt.begin()
      if (!controller || !props.canWrite) return false
      try {
        await deleteDataset({
          workspaceId: props.workspaceId,
          datasetId: props.dataset.id,
          revision: props.dataset.revision,
          session: props.session,
          signal: controller.signal,
        })
        return attempt.current(controller)
      } finally {
        attempt.finish(controller)
      }
    },
    onSuccess: (deleted) => {
      if (deleted) {
        toast.success(t('Dataset deleted'))
        props.onDeleted()
      }
    },
    onError: (error) =>
      handleServerError(error, t('Unable to delete the dataset')),
  })
  return (
    <ConfirmDialog
      className='[--primary-foreground:var(--background)] [--primary:var(--foreground)]'
      open={props.visible ?? true}
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) props.onClose()
      }}
      title={t('Delete dataset')}
      desc={t(
        'Delete “{{name}}” and all of its versions? This cannot be undone.',
        { name: props.dataset.name }
      )}
      destructive
      confirmText={t('Delete')}
      disabled={!props.canWrite}
      isLoading={mutation.isPending}
      handleConfirm={() => mutation.mutate()}
    >
      {mutation.isError && (
        <p role='alert' className='text-destructive text-sm'>
          {t(
            'Deletion failed. Refresh the dataset if another member has changed it.'
          )}
        </p>
      )}
    </ConfirmDialog>
  )
}
