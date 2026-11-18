import { Link } from '@tanstack/react-router'
import { useEffect, useId } from 'react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'

import type { useFundingKeys } from '../hooks/use-funding-keys'

const reasons = {
  disabled: 'Key is disabled',
  expired: 'Key has expired',
  exhausted: 'Key quota is exhausted',
  unsupported_policy: 'Key policy does not support background execution',
  subscription:
    'This legacy funding configuration is unavailable. Use your personal wallet.',
  wallet_empty: 'Your personal balance is empty',
} as const

type FundingKeyFieldProps = {
  directory: ReturnType<typeof useFundingKeys>
  disabled?: boolean
  invalid?: boolean
} & (
  | { settings: true }
  | { settings?: false; value: string; onChange: (value: string) => void }
)

export function FundingKeyField(props: FundingKeyFieldProps) {
  const { t } = useTranslation()
  const id = useId()
  const directory = props.directory
  const { funding, fundingLive } = directory
  const value = props.settings ? directory.preferredId : props.value
  const onChange = props.settings ? undefined : props.onChange
  useEffect(() => {
    if (onChange && !props.disabled && value !== directory.selectedId) {
      onChange(directory.selectedId)
    }
  }, [onChange, props.disabled, value, directory.selectedId])

  let storageError = ''
  if (directory.preferenceState === 'unavailable') {
    storageError = t(
      'Unable to read your saved Key. Allow browser storage and try again.'
    )
  } else if (directory.saveStatus === 'error') {
    storageError = t(
      'Unable to save your default Key. Allow browser storage and try again.'
    )
  }
  const unavailable =
    fundingLive &&
    (directory.preferenceState === 'invalid' ||
      Boolean(directory.preferredId && !directory.selectedId))
  const selected = fundingLive
    ? funding.data?.items.find(
        (item) => item.id === directory.selectedId && item.available
      )
    : undefined

  if (!props.settings) {
    let message = t('Set an available personal AIToken Key to run tasks.')
    if (storageError) message = storageError
    else if (unavailable) {
      message = t(
        'Your default Key is unavailable. Choose another personal Key.'
      )
    } else if (funding.isError) message = t('Unable to load funding API Keys.')
    else if (funding.isFetching) message = t('Loading funding API Keys...')
    else if (selected) {
      message = t('Using your personal Key: {{name}}', { name: selected.name })
    }
    return (
      <div className='text-muted-foreground text-sm' role='status'>
        {message}{' '}
        <Link
          to='/agent-platform/settings'
          className='text-primary whitespace-nowrap underline underline-offset-4'
        >
          {t('Personal settings')}
        </Link>
        {funding.isError && (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            onClick={() => void funding.refetch()}
          >
            {t('Retry')}
          </Button>
        )}
      </div>
    )
  }

  return (
    <FieldSet
      data-invalid={props.invalid || unavailable || Boolean(storageError)}
    >
      <FieldLegend id={`${id}-label`}>{t('AIToken Key')}</FieldLegend>
      <FieldDescription id={`${id}-description`}>
        {t(
          'Use your personal AIToken Key. AIToken applies your account billing settings.'
        )}
      </FieldDescription>
      {funding.data && !funding.isError && (
        <RadioGroup
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-description`}
          aria-invalid={props.invalid || unavailable}
          value={directory.preferredId}
          disabled={props.disabled || !fundingLive}
          onValueChange={(next) => {
            if (typeof next === 'string') directory.rememberKey(next)
          }}
          className='gap-0'
        >
          {funding.data.items.map((item) => (
            <Field
              key={item.id}
              orientation='horizontal'
              className='min-h-14 items-center gap-3 border-b py-3 last:border-b-0'
            >
              <RadioGroupItem
                id={`${id}-${item.id}`}
                value={item.id}
                disabled={!item.available}
                aria-labelledby={`${id}-${item.id}-name`}
                aria-describedby={
                  item.reason ? `${id}-${item.id}-reason` : undefined
                }
              />
              <FieldLabel
                htmlFor={`${id}-${item.id}`}
                className='min-h-11 min-w-0 flex-1 cursor-pointer flex-col items-start justify-center gap-1'
              >
                <span id={`${id}-${item.id}-name`} className='wrap-anywhere'>
                  {item.name}
                </span>
                {item.reason && (
                  <span
                    id={`${id}-${item.id}-reason`}
                    className='text-muted-foreground text-sm font-normal wrap-anywhere'
                  >
                    {t(reasons[item.reason])}
                  </span>
                )}
              </FieldLabel>
              {item.id === directory.preferredId && (
                <Badge variant='secondary'>{t('Default')}</Badge>
              )}
            </Field>
          ))}
        </RadioGroup>
      )}
      {storageError && <FieldError>{storageError}</FieldError>}
      {unavailable && (
        <FieldError>
          {t('Your default Key is unavailable. Choose another personal Key.')}
        </FieldError>
      )}
      {props.invalid && !unavailable && (
        <FieldError>{t('Choose an available funding API Key.')}</FieldError>
      )}
      {directory.saveStatus === 'saved' &&
        directory.selectedId &&
        !storageError && (
          <p role='status' className='text-sm'>
            {t('Default personal Key saved.')}
          </p>
        )}
      {funding.isFetching && (
        <p role='status' className='text-muted-foreground text-sm'>
          {t('Loading funding API Keys...')}
        </p>
      )}
      {funding.isError && (
        <FieldError>
          {t('Unable to load funding API Keys.')}{' '}
          <Button
            type='button'
            variant='ghost'
            size='sm'
            onClick={() => void funding.refetch()}
          >
            {t('Retry')}
          </Button>
        </FieldError>
      )}
      {fundingLive && funding.data?.items.length === 0 && (
        <p className='text-muted-foreground text-sm'>
          {t('Create a personal Key in AIToken, then refresh this page.')}
        </p>
      )}
    </FieldSet>
  )
}
