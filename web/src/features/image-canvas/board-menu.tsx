import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  Check,
  Copy,
  ChevronDown,
  CloudCheck,
  CloudUpload,
  Download,
  FileImage,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { handleServerError } from '@/lib/handle-server-error'
import { getServerErrorStatus } from '@/lib/server-error-message'

import { CanvasSizeError, type useAutoSave } from './cloud'
import {
  currentBoard,
  newBoard,
  startEditing,
  updateBoard,
  type Editor,
} from './document'
import { exportCanvas } from './export'
import { downloadImage } from './image-files'

export function BoardMenu(props: {
  userId: number
  state: Editor
  onChange: (state: Editor) => void
  busy: boolean
  save: ReturnType<typeof useAutoSave>
  reload: () => void
}) {
  const { t } = useTranslation()
  const [dialog, setDialog] = useState<
    'create' | 'duplicate' | 'rename' | 'delete' | 'reload' | 'purge' | null
  >(null)
  const [search, setSearch] = useState('')
  const [name, setName] = useState('')
  const board = currentBoard(props.state)
  const client = useQueryClient()
  const png = useMutation({
    mutationFn: () => exportCanvas(client, props.userId, board.items),
    onSuccess: downloadImage,
    onError: (error) =>
      handleServerError(error, t('Could not export the canvas.')),
    retry: false,
    gcTime: 0,
    meta: { errorToast: false },
  })
  const boards = props.state.album.boards
  const title = board.name || t('Untitled canvas')
  const filtered = boards.filter((b) =>
    (b.name || t('Untitled canvas'))
      .toLowerCase()
      .includes(search.toLowerCase().trim())
  )
  const conflict = getServerErrorStatus(props.save.error) === 409
  let failure = t('Canvas not saved.')
  if (conflict) failure = t('This canvas changed elsewhere.')
  if (props.save.error instanceof CanvasSizeError) {
    failure = t('Canvas is too large to save. Remove some items and retry.')
  }
  const close = () => setDialog(null)
  let dialogTitle = t('New canvas')
  if (dialog === 'duplicate') dialogTitle = t('Duplicate canvas')
  if (dialog === 'rename') dialogTitle = t('Rename')

  const submit = () => {
    if (!name.trim()) return
    if (dialog === 'create' || dialog === 'duplicate') {
      const next = newBoard(name.trim())
      if (dialog === 'duplicate') next.items = board.items
      props.onChange(startEditing([...boards, next], next.id))
    } else props.onChange(updateBoard(props.state, { name: name.trim() }))
    close()
  }
  const remove = () => {
    const remaining = boards.filter((entry) => entry.id !== board.id)
    if (!remaining.length) remaining.push(newBoard())
    props.onChange(startEditing(remaining, remaining[0].id))
    close()
  }

  return (
    <>
      <div className='ic-panel ic-project'>
        <Button
          render={<Link to='/dashboard' />}
          variant='ghost'
          size='icon-lg'
          aria-label={t('Back to dashboard')}
          title={t('Back to dashboard')}
        >
          <ArrowLeft />
        </Button>
        <span className='ic-divider' />
        <DropdownMenu
          onOpenChange={(open) => {
            if (open) setSearch('')
          }}
        >
          <DropdownMenuTrigger
            render={<Button variant='ghost' className='min-w-0 shrink gap-2' />}
            aria-label={t('My canvases')}
          >
            <FileImage className='ic-ink hidden sm:block' />
            <span className='truncate font-semibold'>{title}</span>
            <ChevronDown />
          </DropdownMenuTrigger>
          <DropdownMenuContent className='w-60'>
            <DropdownMenuGroup>
              <DropdownMenuItem
                disabled={props.busy}
                onClick={() => {
                  setName('')
                  setDialog('create')
                }}
              >
                <Plus />
                {t('New canvas')}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={props.busy}
                onClick={() => {
                  setName(t('Copy of {{name}}', { name: title }).slice(0, 64))
                  setDialog('duplicate')
                }}
              >
                <Copy />
                {t('Duplicate canvas')}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={props.busy}
                onClick={() => {
                  setName(title)
                  setDialog('rename')
                }}
              >
                <Pencil />
                {t('Rename')}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={png.isPending || !board.items.length}
                onClick={() => png.mutate()}
              >
                <Download />
                {t('Export canvas as PNG')}
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            {boards.length > 3 && (
              <Input
                type='search'
                className='mb-1 h-8'
                placeholder={t('Search canvases')}
                aria-label={t('Search canvases')}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    !['Escape', 'Tab', 'ArrowDown', 'ArrowUp'].includes(
                      event.key
                    )
                  ) {
                    event.stopPropagation()
                  }
                }}
              />
            )}
            <DropdownMenuGroup className='max-h-60 overflow-y-auto'>
              {!filtered.length && (
                <DropdownMenuItem disabled>
                  {t('No canvases found')}
                </DropdownMenuItem>
              )}
              {filtered.map((entry) => (
                <DropdownMenuItem
                  key={entry.id}
                  disabled={props.busy}
                  onClick={() => {
                    if (entry.id !== board.id) {
                      props.onChange(startEditing(boards, entry.id))
                    }
                  }}
                >
                  <span className='min-w-0 flex-1 truncate'>
                    {entry.name || t('Untitled canvas')}
                  </span>
                  {entry.id === board.id && <Check />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem
                disabled={props.busy}
                onClick={() => setDialog('purge')}
              >
                <CloudUpload />
                {t('Free up image storage')}
              </DropdownMenuItem>
              <DropdownMenuItem
                variant='destructive'
                disabled={props.busy}
                onClick={() => setDialog('delete')}
              >
                <Trash2 />
                {t('Delete canvas')}
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {!props.save.error && (
          <span
            className='ic-status'
            role='status'
            title={props.save.dirty ? t('Saving...') : t('Saved to cloud')}
          >
            {props.save.dirty ? (
              <CloudUpload size={16} />
            ) : (
              <CloudCheck size={16} />
            )}
            <span className='hidden lg:inline'>
              {props.save.dirty ? t('Saving...') : t('Saved to cloud')}
            </span>
          </span>
        )}
      </div>
      {!!props.save.error && (
        <div role='alert' className='ic-panel ic-failure'>
          <TriangleAlert size={17} />
          {failure}
          <Button
            size='sm'
            disabled={props.busy}
            onClick={conflict ? () => setDialog('reload') : props.save.retry}
          >
            {conflict ? t('Reload') : t('Retry')}
          </Button>
        </div>
      )}
      <Dialog
        open={
          dialog === 'create' || dialog === 'rename' || dialog === 'duplicate'
        }
        onOpenChange={(open) => {
          if (!open) close()
        }}
        title={dialogTitle}
        description={
          dialog === 'duplicate'
            ? t('Create a copy of this canvas with all its nodes and results.')
            : undefined
        }
        contentClassName='sm:max-w-sm'
      >
        <form
          className='flex flex-col gap-4'
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <Input
            aria-label={t('Canvas name')}
            maxLength={64}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t('Canvas name')}
          />
          <Button type='submit' disabled={!name.trim()}>
            {t('Save')}
          </Button>
        </form>
      </Dialog>
      <ConfirmDialog
        open={dialog === 'purge'}
        onOpenChange={(open) => {
          if (!open) close()
        }}
        destructive
        title={t('Free up image storage')}
        desc={t(
          'Remove images kept for undo and clear the current edit history?'
        )}
        confirmText={t('Continue')}
        handleConfirm={() => {
          props.onChange(startEditing(boards, board.id))
          close()
        }}
      />
      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={(open) => {
          if (!open) close()
        }}
        destructive
        title={t('Delete canvas')}
        desc={t('This will remove all items and the workflow on this canvas.')}
        confirmText={t('Delete')}
        handleConfirm={remove}
      />
      <ConfirmDialog
        open={dialog === 'reload'}
        onOpenChange={(open) => {
          if (!open) close()
        }}
        title={t('Reload')}
        desc={t('Discard unsaved changes and load the cloud version?')}
        confirmText={t('Reload')}
        handleConfirm={() => {
          close()
          props.reload()
        }}
      />
    </>
  )
}
