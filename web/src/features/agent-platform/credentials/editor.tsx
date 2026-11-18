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
import { useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'

import { useWorkspaceWriteAttempt } from '../hooks/use-workspace-write-attempt'
import { generateWorkspaceWriteKey } from '../lib/workspace-write-fields'
import type { WorkspaceWriteSession } from '../lib/workspace-write-transport'
import { changeCredential, createCredential, CredentialApiError } from './api'
import {
  credentialChangeSchemas,
  credentialCreateSchema,
  credentialKindLabels,
  credentialKinds,
  type Credential,
  type CredentialAction,
} from './schemas'

type EditorProps = {
  workspaceId: string
  session: WorkspaceWriteSession
  mode: 'create' | CredentialAction
  credential?: Credential
  verified: boolean
  onClose: () => void
  onSaved: () => void
  onAccessLost: () => void
}
const titles = {
  create: 'Add credential',
  edit: 'Edit credential',
  rotate: 'Rotate credential',
  revoke: 'Revoke credential',
} as const
const descriptions = {
  create:
    'Save a service credential for this workspace. Its secret can only be written, never read back.',
  edit: 'Update its name and allowed domains. The saved secret stays unchanged.',
  rotate:
    'Replace the saved secret. The previous value will stop being used for future requests.',
  revoke:
    'Revocation is permanent. Future use will be blocked; requests already sent cannot be undone. Connected services and schedules may need a replacement credential.',
} as const

/** Keep secrets in a transient native input, outside form stores and mutation caches. */
export function CredentialEditor(props: EditorProps) {
  const { t } = useTranslation()
  const form = useRef<HTMLFormElement>(null)
  const secret = useRef<HTMLInputElement>(null)
  const attempt = useWorkspaceWriteAttempt(props.session)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string>()
  const [invalid, setInvalid] = useState<string[]>([])
  const [blocked, setBlocked] = useState(false)
  const key = useRef<string | null>(null)
  const requiresSecret = props.mode === 'create' || props.mode === 'rotate'
  const metadata = props.mode === 'create' || props.mode === 'edit'
  const reasonRequired = props.mode === 'rotate' || props.mode === 'revoke'
  const disabled = busy || blocked || !props.verified

  const submit = async (event?: FormEvent) => {
    event?.preventDefault()
    if (disabled || !form.current) return
    const values = new FormData(form.current)
    const hosts = String(values.get('allowed_hosts') ?? '')
      .split(/[\s,;]+/)
      .filter(Boolean)
    const body: Record<string, unknown> = {
      expected_revision: props.credential?.revision,
    }
    if (metadata) {
      body.name = String(values.get('name') ?? '')
      body.allowed_hosts = hosts
    }
    if (props.mode === 'create') {
      delete body.expected_revision
      body.kind = String(values.get('kind') ?? '')
      body.secret = secret.current?.value ?? ''
      const expiry = String(values.get('expires_at') ?? '')
      if (expiry) body.expires_at = new Date(expiry).getTime()
    }
    if (props.mode === 'rotate') body.new_secret = secret.current?.value ?? ''
    if (reasonRequired) body.reason = String(values.get('reason') ?? '')
    const schema =
      props.mode === 'create'
        ? credentialCreateSchema
        : credentialChangeSchemas[props.mode]
    const parsed = schema.safeParse(body)
    // Drop the FormData copy before the asynchronous request; it never enters React state.
    values.delete('secret')
    if (!parsed.success) {
      setInvalid(
        parsed.error.issues.map((issue) => String(issue.path[0] ?? ''))
      )
      setFailure('Check the marked fields and try again.')
      return
    }
    const controller = attempt.begin()
    if (!controller) return
    if (secret.current) secret.current.value = ''
    setBusy(true)
    setInvalid([])
    setFailure(undefined)
    try {
      if (props.mode === 'create') {
        key.current ??= generateWorkspaceWriteKey('create')
        await createCredential(
          props.workspaceId,
          credentialCreateSchema.parse(parsed.data),
          key.current,
          props.session,
          controller.signal
        )
      } else if (props.credential) {
        await changeCredential(
          props.workspaceId,
          props.credential,
          props.mode,
          parsed.data,
          props.session,
          controller.signal
        )
      }
      if (!attempt.current(controller)) return
      form.current?.reset()
      props.onSaved()
    } catch (error) {
      if (!attempt.current(controller)) return
      if (
        error instanceof CredentialApiError &&
        [401, 403, 404].includes(error.status ?? 0)
      ) {
        props.onAccessLost()
        return
      }
      if (error instanceof CredentialApiError && error.status === 503) {
        setFailure(
          'Credential storage is unavailable. Ask your administrator to check the encryption configuration. Listing and revocation remain available when permitted.'
        )
      } else if (error instanceof CredentialApiError && error.status === 409) {
        setBlocked(true)
        setFailure(
          'This credential or request has changed. Close this form and refresh the list before making another change.'
        )
      } else if (
        error instanceof CredentialApiError &&
        [400, 413, 422].includes(error.status ?? 0)
      ) {
        setFailure(
          'Unable to save this credential. Check the fields and re-enter the secret if required.'
        )
      } else {
        setBlocked(true)
        setFailure(
          'The result is not confirmed. This request will not be sent again. Close this form and refresh the list to check its latest state before taking another action.'
        )
      }
    } finally {
      if ('secret' in parsed.data) parsed.data.secret = ''
      if ('new_secret' in parsed.data) parsed.data.new_secret = ''
      delete body.secret
      delete body.new_secret
      if (attempt.current(controller)) setBusy(false)
      attempt.finish(controller)
    }
  }
  const close = () => {
    if (busy) return
    if (secret.current) secret.current.value = ''
    form.current?.reset()
    props.onClose()
  }
  const fields = (
    <form
      ref={form}
      autoComplete='off'
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      <FieldGroup>
        {props.credential && (
          <p className='text-sm font-medium [overflow-wrap:anywhere]'>
            {props.credential.name}
          </p>
        )}
        {metadata && (
          <>
            <Field data-invalid={invalid.includes('name')}>
              <FieldLabel htmlFor='credential-name'>
                {t('Credential name')}
              </FieldLabel>
              <Input
                id='credential-name'
                name='name'
                defaultValue={props.credential?.name ?? ''}
                disabled={disabled}
                aria-required='true'
                aria-invalid={invalid.includes('name')}
                maxLength={256}
              />
              {invalid.includes('name') && (
                <FieldError>
                  {t('Enter a name of up to 128 characters.')}
                </FieldError>
              )}
            </Field>
            {props.mode === 'create' && (
              <Field>
                <FieldLabel htmlFor='credential-kind'>
                  {t('Credential type')}
                </FieldLabel>
                <NativeSelect
                  id='credential-kind'
                  name='kind'
                  className='w-full'
                  defaultValue='api_key'
                  disabled={disabled}
                >
                  {credentialKinds
                    .filter((kind) => kind !== 'oauth')
                    .map((kind) => (
                      <NativeSelectOption key={kind} value={kind}>
                        {t(credentialKindLabels[kind])}
                      </NativeSelectOption>
                    ))}
                </NativeSelect>
              </Field>
            )}
            <Field data-invalid={invalid.includes('allowed_hosts')}>
              <FieldLabel htmlFor='credential-hosts'>
                {t('Allowed domains')}
              </FieldLabel>
              <Textarea
                id='credential-hosts'
                name='allowed_hosts'
                rows={2}
                defaultValue={props.credential?.allowed_hosts.join('\n') ?? ''}
                placeholder='api.example.com'
                disabled={disabled}
                aria-required='true'
                aria-invalid={invalid.includes('allowed_hosts')}
                spellCheck={false}
                autoCapitalize='none'
              />
              <FieldDescription>
                {t(
                  'Enter up to 16 exact domains, separated by new lines or commas. URLs, ports and wildcards are not allowed.'
                )}
              </FieldDescription>
              {invalid.includes('allowed_hosts') && (
                <FieldError>
                  {t('Enter valid exact domains, such as api.example.com.')}
                </FieldError>
              )}
            </Field>
          </>
        )}
        {requiresSecret && (
          <Field
            data-invalid={
              invalid.includes('secret') || invalid.includes('new_secret')
            }
          >
            <FieldLabel htmlFor='credential-secret'>
              {t(props.mode === 'rotate' ? 'New secret' : 'Secret')}
            </FieldLabel>
            <Input
              ref={secret}
              id='credential-secret'
              name='secret'
              type='password'
              autoComplete='new-password'
              spellCheck={false}
              autoCapitalize='none'
              disabled={disabled}
              aria-required='true'
              aria-invalid={
                invalid.includes('secret') || invalid.includes('new_secret')
              }
            />
            <FieldDescription>
              {t(
                'The value is cleared after submission and cannot be viewed later. Do not paste a saved-value placeholder.'
              )}
            </FieldDescription>
            {(invalid.includes('secret') || invalid.includes('new_secret')) && (
              <FieldError>
                {t(
                  'Enter a nonempty secret of up to 12,000 UTF-8 bytes without control characters.'
                )}
              </FieldError>
            )}
          </Field>
        )}
        {props.mode === 'create' && (
          <Field data-invalid={invalid.includes('expires_at')}>
            <FieldLabel htmlFor='credential-expiry'>
              {t('Expires at (optional)')}
            </FieldLabel>
            <Input
              id='credential-expiry'
              name='expires_at'
              type='datetime-local'
              disabled={disabled}
              aria-invalid={invalid.includes('expires_at')}
            />
            <FieldDescription>
              {t('Use your local time. Leave empty for no expiration.')}
            </FieldDescription>
            {invalid.includes('expires_at') && (
              <FieldError>
                {t('Choose an expiration time in the future.')}
              </FieldError>
            )}
          </Field>
        )}
        {reasonRequired && (
          <Field data-invalid={invalid.includes('reason')}>
            <FieldLabel htmlFor='credential-reason'>{t('Reason')}</FieldLabel>
            <Textarea
              id='credential-reason'
              name='reason'
              rows={2}
              disabled={disabled}
              aria-required='true'
              aria-invalid={invalid.includes('reason')}
            />
            <FieldDescription>
              {t(
                'Explain the change without including secrets. Up to 1,024 UTF-8 bytes.'
              )}
            </FieldDescription>
            {invalid.includes('reason') && (
              <FieldError>
                {t('Enter a reason of up to 1,024 UTF-8 bytes.')}
              </FieldError>
            )}
          </Field>
        )}
      </FieldGroup>
      {!props.verified && (
        <p role='status' className='text-muted-foreground mt-4 text-sm'>
          {t('Confirming workspace access...')}
        </p>
      )}
      {failure && (
        <p role='alert' className='text-destructive mt-4 text-sm'>
          {t(failure)}
        </p>
      )}
      {props.mode !== 'revoke' && (
        <div className='mt-6 flex flex-wrap justify-end gap-2'>
          <Button
            type='button'
            variant='outline'
            disabled={busy}
            onClick={close}
          >
            {t(blocked ? 'Close and refresh' : 'Cancel')}
          </Button>
          <Button type='submit' disabled={disabled}>
            {t(busy ? 'Saving...' : titles[props.mode])}
          </Button>
        </div>
      )}
    </form>
  )
  if (props.mode === 'revoke') {
    return (
      <ConfirmDialog
        open
        onOpenChange={(open) => {
          if (!open) close()
        }}
        title={t(titles.revoke)}
        desc={t(descriptions.revoke)}
        destructive
        isLoading={busy}
        disabled={disabled}
        confirmText={t('Revoke credential')}
        cancelBtnText={t(blocked ? 'Close and refresh' : 'Cancel')}
        handleConfirm={() => void submit()}
      >
        {fields}
      </ConfirmDialog>
    )
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
      title={t(titles[props.mode])}
      description={t(descriptions[props.mode])}
      contentClassName='sm:max-w-xl'
    >
      {fields}
    </Dialog>
  )
}
