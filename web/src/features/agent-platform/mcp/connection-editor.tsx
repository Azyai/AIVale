import { randomUUID } from '@/lib/random-id'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'

import { listCredentials } from '../credentials/api'
import { saveConnection } from './api'
import {
  failureMessage,
  useMCPAction,
  useMCPQuery,
  type MCPScope,
} from './queries'
import {
  connectionInputSchema,
  type Connection,
  type ConnectionInput,
} from './schemas'

export function ConnectionEditor(props: {
  scope: MCPScope
  connection?: Connection
  onClose: () => void
  onSaved: (connection: Connection) => void
}) {
  const { t } = useTranslation()
  const action = useMCPAction(props.scope)
  const key = useRef(randomUUID())
  const [page, setPage] = useState(1)
  const form = useForm<ConnectionInput>({
    resolver: zodResolver(connectionInputSchema),
    defaultValues: {
      name: props.connection?.name ?? '',
      endpoint_url: props.connection?.endpoint_url ?? '',
      transport: 'http',
      auth_mode: props.connection?.auth_mode ?? 'none',
      credential_id: props.connection?.credential_id ?? undefined,
    },
  })
  const authMode = form.watch('auth_mode')
  const credentials = useMCPQuery(
    props.scope,
    ['credential-metadata', authMode, page],
    (signal) =>
      listCredentials(
        props.scope.workspaceId,
        {
          page,
          page_size: 20,
          type: authMode === 'none' ? '' : authMode,
          status: 'active',
        },
        signal
      ),
    authMode !== 'none'
  )
  const disabled = !props.scope.enabled || action.busy
  const submit = form.handleSubmit(async (input) => {
    if (disabled || (authMode !== 'none' && !credentials.live)) return
    const result = await action.execute((signal) =>
      saveConnection(
        props.scope.workspaceId,
        input,
        props.connection,
        key.current,
        props.scope.session,
        signal
      )
    )
    if (result.kind === 'success') props.onSaved(result.data)
  })
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !action.busy) props.onClose()
      }}
      title={t(props.connection ? 'Edit MCP connection' : 'Add MCP connection')}
      description={t(
        'Connect a remote HTTP server. Credentials are referenced by name; secrets are never shown.'
      )}
    >
      <form onSubmit={submit} className='space-y-6'>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor='mcp-name'>{t('Connection name')}</FieldLabel>
            <Input
              id='mcp-name'
              autoComplete='off'
              disabled={disabled}
              {...form.register('name')}
            />
            {form.formState.errors.name && (
              <FieldError>{t('Enter a connection name.')}</FieldError>
            )}
          </Field>
          <Field>
            <FieldLabel htmlFor='mcp-endpoint'>
              {t('Server endpoint')}
            </FieldLabel>
            <Input
              id='mcp-endpoint'
              type='url'
              placeholder='https://mcp.deepwiki.com/mcp'
              autoComplete='off'
              disabled={disabled}
              {...form.register('endpoint_url')}
            />
            {form.formState.errors.endpoint_url && (
              <FieldError>
                {t(
                  'Use an HTTP or HTTPS URL without embedded credentials, query parameters or fragments.'
                )}
              </FieldError>
            )}
          </Field>
          <Field>
            <FieldLabel htmlFor='mcp-auth'>{t('Authentication')}</FieldLabel>
            <NativeSelect
              id='mcp-auth'
              className='w-full'
              value={authMode}
              disabled={disabled}
              onChange={(event) => {
                form.setValue(
                  'auth_mode',
                  event.target.value as ConnectionInput['auth_mode']
                )
                form.setValue('credential_id', undefined)
                setPage(1)
              }}
            >
              <NativeSelectOption value='none'>
                {t('No authentication')}
              </NativeSelectOption>
              <NativeSelectOption value='api_key'>
                {t('API key')}
              </NativeSelectOption>
              <NativeSelectOption value='bearer'>
                {t('Bearer token')}
              </NativeSelectOption>
            </NativeSelect>
          </Field>
          {authMode !== 'none' && (
            <Field>
              <FieldLabel htmlFor='mcp-credential'>
                {t('Service credential')}
              </FieldLabel>
              <NativeSelect
                id='mcp-credential'
                className='w-full'
                disabled={disabled || !credentials.live}
                value={form.watch('credential_id') ?? ''}
                onChange={(event) =>
                  form.setValue(
                    'credential_id',
                    event.target.value || undefined
                  )
                }
              >
                <NativeSelectOption value=''>
                  {t('Choose a credential')}
                </NativeSelectOption>
                {form.watch('credential_id') &&
                  !credentials.data?.items.some(
                    (item) => item.id === form.watch('credential_id')
                  ) && (
                    <NativeSelectOption value={form.watch('credential_id')}>
                      #{form.watch('credential_id')}
                    </NativeSelectOption>
                  )}
                {credentials.data?.items.map((item) => (
                  <NativeSelectOption key={item.id} value={item.id}>
                    {item.name} · {item.allowed_hosts.join(', ')}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              {credentials.isError && (
                <p role='alert'>
                  {t('Unable to load credentials')}{' '}
                  <Button
                    type='button'
                    variant='ghost'
                    onClick={() => void credentials.refetch()}
                  >
                    {t('Retry')}
                  </Button>
                </p>
              )}
              <div className='flex flex-wrap gap-2'>
                <Button
                  type='button'
                  variant='ghost'
                  disabled={page === 1 || disabled}
                  onClick={() => setPage((value) => value - 1)}
                >
                  {t('Previous')}
                </Button>
                <Button
                  type='button'
                  variant='ghost'
                  disabled={
                    disabled ||
                    !credentials.live ||
                    page * 20 >= (credentials.data?.total ?? 0)
                  }
                  onClick={() => setPage((value) => value + 1)}
                >
                  {t('Next')}
                </Button>
                <Button
                  type='button'
                  variant='link'
                  render={
                    <Link
                      to='/agent-platform/w/$workspace_id/credentials'
                      params={{ workspace_id: props.scope.workspaceId }}
                      search={{ page: 1, page_size: 20, type: '', status: '' }}
                    />
                  }
                >
                  {t('Manage credentials')}
                </Button>
              </div>
            </Field>
          )}
        </FieldGroup>
        {Object.keys(form.formState.errors).length > 0 && (
          <p role='alert' className='text-destructive text-sm'>
            {t('Check the connection fields and select a matching credential.')}
          </p>
        )}
        {action.error && (
          <p role='alert' className='text-destructive text-sm'>
            {t(failureMessage(action.error))}
          </p>
        )}
        <div className='flex justify-end gap-2'>
          <Button
            type='button'
            variant='outline'
            disabled={action.busy}
            onClick={props.onClose}
          >
            {t('Cancel')}
          </Button>
          <Button
            type='submit'
            disabled={disabled || (authMode !== 'none' && !credentials.live)}
          >
            {t(action.busy ? 'Saving...' : 'Save connection')}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
