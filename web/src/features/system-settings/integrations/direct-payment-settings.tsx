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
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useMemo, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { z } from 'zod'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import { verifySavedAlipaySettings } from '../api'
import { useSystemOptions } from '../hooks/use-system-options'
import type { UpdateOptionResponse } from '../types'
import { AlipayVerificationPanel } from './alipay-verification-panel'

const profileSchema = z.object({
  enabled: z.boolean(),
  sandbox: z.boolean(),
  appId: z.string().trim(),
  accountId: z.string().trim(),
  certificateSerial: z.string().trim(),
  platformKeyId: z.string().trim(),
  publicKey: z.string().trim(),
  privateKey: z.string().trim(),
  apiV3Key: z.string().trim(),
})

type ProfileValues = z.infer<typeof profileSchema>
type Provider = 'alipay' | 'wechat'

export function DirectPaymentSettings(props: { provider: Provider }) {
  const options = useSystemOptions()
  const values = useMemo(
    () =>
      new Map(options.data?.data?.map((option) => [option.key, option.value])),
    [options.data?.data]
  )
  const alipay = props.provider === 'alipay'
  const verification = useMutation({
    mutationFn: verifySavedAlipaySettings,
    meta: { errorToast: false },
    retry: false,
  })
  const prefix = alipay ? 'AlipayPay' : 'WeChatPay'
  const get = (suffix: string) => values.get(prefix + suffix) ?? ''
  const enabled = get('Enabled') === 'true'
  const sandbox = alipay && get('Sandbox') === 'true'
  const manualSettlement = alipay && get('ManualSettlement') === 'true'
  const privateKeyConfigured = get('PrivateKeyConfigured') === 'true'
  const apiV3KeyConfigured = get('APIv3KeyConfigured') === 'true'
  const defaults: ProfileValues = {
    enabled,
    sandbox,
    appId: get('AppID'),
    accountId: get(alipay ? 'SellerID' : 'MerchantID'),
    certificateSerial: get('MerchantSerial'),
    platformKeyId: get('PlatformKeyID'),
    publicKey: get(alipay ? 'PublicKey' : 'PlatformPublicKey'),
    privateKey: '',
    apiV3Key: '',
  }

  return (
    <DirectPaymentProfile
      key={JSON.stringify([
        props.provider,
        defaults,
        privateKeyConfigured,
        apiV3KeyConfigured,
      ])}
      provider={props.provider}
      defaults={defaults}
      encryptionReady={
        values.get('PaymentCredentialEncryptionReady') === 'true'
      }
      sandboxAllowed={values.get('AlipayPaySandboxAllowed') === 'true'}
      manualSettlement={manualSettlement}
      privateKeyConfigured={privateKeyConfigured}
      apiV3KeyConfigured={apiV3KeyConfigured}
      alipayVerification={
        alipay
          ? {
              checking: verification.isPending,
              onVerify: () => verification.mutate(),
              onClear: verification.reset,
              panel: (
                <AlipayVerificationPanel
                  checking={verification.isPending}
                  failed={verification.isError}
                  result={verification.data}
                  paymentEnabled={enabled}
                  manualSettlement={manualSettlement}
                />
              ),
            }
          : undefined
      }
    />
  )
}

function DirectPaymentProfile(props: {
  provider: Provider
  defaults: ProfileValues
  encryptionReady: boolean
  sandboxAllowed: boolean
  manualSettlement: boolean
  privateKeyConfigured: boolean
  apiV3KeyConfigured: boolean
  alipayVerification?: {
    checking: boolean
    onVerify: () => void
    onClear: () => void
    panel: React.ReactNode
  }
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const id = useId()
  const [confirmClear, setConfirmClear] = useState(false)
  const alipay = props.provider === 'alipay'
  const form = useForm({
    resolver: zodResolver(profileSchema),
    defaultValues: props.defaults,
  })
  const { isDirty, isSubmitting } = form.formState
  const hasStoredSecret = props.privateKeyConfigured || props.apiV3KeyConfigured

  const save = async (values: ProfileValues, clearSecrets = false) => {
    const account = {
      enabled: clearSecrets ? false : values.enabled,
      app_id: values.appId,
      private_key: clearSecrets ? null : values.privateKey || undefined,
    }
    const details = alipay
      ? {
          sandbox: values.sandbox,
          seller_id: values.accountId,
          public_key: values.publicKey,
        }
      : {
          merchant_id: values.accountId,
          merchant_serial: values.certificateSerial,
          platform_key_id: values.platformKeyId,
          platform_public_key: values.publicKey,
          api_v3_key: clearSecrets ? null : values.apiV3Key || undefined,
        }
    try {
      const response = await api.put<UpdateOptionResponse>(
        '/api/option/direct-payment',
        {
          provider: props.provider,
          ...account,
          ...details,
        }
      )
      requireServerSuccess(response.data)
      form.reset({
        ...values,
        enabled: account.enabled,
        privateKey: '',
        apiV3Key: '',
      })
      if (clearSecrets) props.alipayVerification?.onClear()
      else props.alipayVerification?.onVerify()
      await queryClient.invalidateQueries({ queryKey: ['system-options'] })
      toast.success(t('Setting updated successfully'))
      setConfirmClear(false)
    } catch (error) {
      handleServerError(error, t('Could not save payment settings'))
    }
  }

  return (
    <div className='max-w-3xl space-y-5'>
      <div>
        <h3 className='text-lg font-medium'>
          {alipay ? t('Alipay website payments') : t('WeChat Native payments')}
        </h3>
        <p className='text-muted-foreground mt-1 text-sm'>
          {alipay
            ? t(
                'Use an Alipay Open Platform app with website payment access or its sandbox credentials.'
              )
            : t(
                'Use a WeChat Pay merchant number with Native payment access and a bound AppID.'
              )}
        </p>
      </div>

      {!props.encryptionReady && (
        <Alert variant='destructive'>
          <AlertTitle>{t('Payment encryption key required')}</AlertTitle>
          <AlertDescription>
            {t(
              'Set PAYMENT_CREDENTIAL_ENCRYPTION_KEY or PAYMENT_CREDENTIAL_ENCRYPTION_KEY_FILE on the server to save payment credentials.'
            )}
          </AlertDescription>
        </Alert>
      )}

      <div className='flex flex-wrap items-center gap-x-6 gap-y-3 border-y py-3'>
        <div className='flex items-center gap-3'>
          <Controller
            name='enabled'
            control={form.control}
            render={({ field }) => (
              <Switch
                id={`${id}-enabled`}
                checked={field.value}
                onCheckedChange={field.onChange}
              />
            )}
          />
          <Label htmlFor={`${id}-enabled`}>
            {t('Enable this payment method')}
          </Label>
        </div>
        {alipay && (
          <div className='flex items-center gap-3'>
            <Controller
              name='sandbox'
              control={form.control}
              render={({ field }) => (
                <Switch
                  id={`${id}-sandbox`}
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  disabled={!props.sandboxAllowed && !field.value}
                />
              )}
            />
            <Label htmlFor={`${id}-sandbox`}>{t('Sandbox mode')}</Label>
          </div>
        )}
      </div>

      {alipay && (
        <p className='text-muted-foreground text-sm'>
          {props.sandboxAllowed
            ? t('Sandbox payments do not add wallet balance.')
            : t(
                'Set ALIPAY_PAY_SANDBOX_ALLOWED=true on the test server to allow sandbox payments.'
              )}
        </p>
      )}

      <div className='grid gap-4 sm:grid-cols-2'>
        <div className='space-y-1.5'>
          <Label htmlFor={`${id}-app-id`}>{t('App ID')}</Label>
          <Input
            id={`${id}-app-id`}
            autoComplete='off'
            {...form.register('appId')}
          />
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor={`${id}-account-id`}>
            {alipay ? t('Alipay seller ID') : t('Merchant ID')}
          </Label>
          <Input
            id={`${id}-account-id`}
            autoComplete='off'
            {...form.register('accountId')}
          />
        </div>
        {!alipay && (
          <>
            <div className='space-y-1.5'>
              <Label htmlFor={`${id}-serial`}>
                {t('Merchant certificate serial number')}
              </Label>
              <Input
                id={`${id}-serial`}
                autoComplete='off'
                {...form.register('certificateSerial')}
              />
            </div>
            <div className='space-y-1.5'>
              <Label htmlFor={`${id}-platform-id`}>
                {t('WeChat Pay public key ID')}
              </Label>
              <Input
                id={`${id}-platform-id`}
                autoComplete='off'
                {...form.register('platformKeyId')}
              />
            </div>
          </>
        )}
        <div className='space-y-1.5'>
          <Label htmlFor={`${id}-public-key`}>
            {alipay ? t('Alipay public key') : t('WeChat Pay public key')}
          </Label>
          <Textarea
            id={`${id}-public-key`}
            rows={4}
            spellCheck={false}
            autoComplete='off'
            {...form.register('publicKey')}
          />
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor={`${id}-private-key`}>
            {alipay
              ? t('Application private key')
              : t('Merchant API private key')}
          </Label>
          <Textarea
            id={`${id}-private-key`}
            rows={4}
            spellCheck={false}
            autoComplete='off'
            placeholder={
              props.privateKeyConfigured
                ? t('Secret saved. Leave blank to keep it.')
                : undefined
            }
            {...form.register('privateKey')}
          />
        </div>
        {!alipay && (
          <div className='space-y-1.5'>
            <Label htmlFor={`${id}-api-v3-key`}>{t('APIv3 key')}</Label>
            <Input
              id={`${id}-api-v3-key`}
              type='password'
              autoComplete='new-password'
              placeholder={
                props.apiV3KeyConfigured
                  ? t('Secret saved. Leave blank to keep it.')
                  : undefined
              }
              {...form.register('apiV3Key')}
            />
          </div>
        )}
      </div>

      {props.manualSettlement ? (
        <Alert role='status'>
          <AlertTitle>{t('Manual review')}</AlertTitle>
          <AlertDescription>
            {t(
              'Customers pay through Alipay. Use Billing History to verify the Alipay transaction and credit the order.'
            )}
          </AlertDescription>
        </Alert>
      ) : (
        <p className='text-muted-foreground text-sm'>
          {t('HTTPS notification path')}{' '}
          <code className='break-all'>/api/user/{props.provider}/notify</code>
        </p>
      )}
      <div className='flex flex-wrap gap-2'>
        <Button
          type='button'
          disabled={
            isSubmitting ||
            !isDirty ||
            !props.encryptionReady ||
            props.alipayVerification?.checking
          }
          onClick={form.handleSubmit((values) => save(values))}
        >
          {isSubmitting ? t('Saving...') : t('Save payment method')}
        </Button>
        {props.alipayVerification && (
          <Button
            type='button'
            variant='outline'
            disabled={
              isSubmitting || isDirty || props.alipayVerification.checking
            }
            onClick={props.alipayVerification.onVerify}
          >
            {t('Test saved settings')}
          </Button>
        )}
        {!props.defaults.enabled && hasStoredSecret && (
          <Button
            type='button'
            variant='outline'
            disabled={
              isSubmitting || isDirty || props.alipayVerification?.checking
            }
            onClick={() => setConfirmClear(true)}
          >
            {t('Remove saved payment secrets')}
          </Button>
        )}
      </div>
      {props.alipayVerification && isDirty && (
        <p className='text-muted-foreground text-sm'>
          {t('Save your changes before testing.')}
        </p>
      )}
      {props.alipayVerification?.panel}
      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title={t('Remove saved payment secrets')}
        desc={t(
          'Reconcile pending orders first. Removing these secrets stops confirmation of orders for this merchant.'
        )}
        confirmText={t('Remove')}
        destructive
        isLoading={isSubmitting}
        handleConfirm={form.handleSubmit((values) => save(values, true))}
      />
    </div>
  )
}
