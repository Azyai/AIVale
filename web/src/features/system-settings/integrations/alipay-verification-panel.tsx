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
import { useTranslation } from 'react-i18next'

import { StatusBadge } from '@/components/status-badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'

import type { AlipayPaymentVerification } from '../api'

export function AlipayVerificationPanel(props: {
  checking: boolean
  failed: boolean
  result?: AlipayPaymentVerification
  paymentEnabled: boolean
  manualSettlement: boolean
}) {
  const { t } = useTranslation()
  const result = props.result
  const gatewayDetails = {
    verified: t(
      'Alipay accepted the signed query, and its response signature was verified.'
    ),
    missing_configuration: t(
      'Save the App ID, seller ID, application private key and Alipay public key.'
    ),
    invalid_configuration: t(
      'Check the saved Alipay identifiers and RSA2 key formats.'
    ),
    sandbox_unavailable: t(
      'Set ALIPAY_PAY_SANDBOX_ALLOWED=true on the test server to allow sandbox payments.'
    ),
    gateway_unavailable: t(
      'Check that the server can reach the Alipay gateway, then try again.'
    ),
    response_unverified: t(
      'Check the Alipay public key for the selected environment.'
    ),
    app_not_online: t(
      'Alipay’s response signature was verified. Check the App ID and publish the matching app in Alipay Open Platform, then test again.'
    ),
    request_rejected: t(
      'Check that the App ID and application key match the selected Alipay environment.'
    ),
  }
  const callbackConfigured = result?.callback === 'https_configured'
  const manual = result?.manual_settlement ?? props.manualSettlement
  let gatewayLabel = t('Needs attention')
  if (result?.status === 'verified') gatewayLabel = t('Verified')
  if (result?.status === 'app_not_online') gatewayLabel = t('App not online')

  return (
    <div role='status' aria-atomic='true'>
      {props.checking && (
        <p className='text-muted-foreground text-sm'>
          {t('Testing saved Alipay settings...')}
        </p>
      )}
      {props.failed && (
        <Alert variant='destructive' role='presentation'>
          <AlertTitle>{t('Could not test saved Alipay settings')}</AlertTitle>
          <AlertDescription>
            {t('Check your connection and try again.')}
          </AlertDescription>
        </Alert>
      )}
      {result && (
        <Alert role='presentation' className='gap-3 p-4'>
          <AlertTitle>
            {result.environment === 'sandbox'
              ? t('Alipay sandbox verification')
              : t('Alipay production verification')}
          </AlertTitle>
          <AlertDescription>
            <dl className='divide-border divide-y'>
              <div className='space-y-1 pb-3'>
                <dt className='text-foreground flex flex-wrap items-center gap-2 font-medium'>
                  {t('Gateway signing')}
                  <StatusBadge
                    variant={
                      result.status === 'verified' ? 'success' : 'warning'
                    }
                    copyable={false}
                  >
                    {gatewayLabel}
                  </StatusBadge>
                </dt>
                <dd>{gatewayDetails[result.status]}</dd>
              </div>
              <div className='space-y-1 py-3'>
                <dt className='text-foreground flex flex-wrap items-center gap-2 font-medium'>
                  {t('Website payment access')}
                  <StatusBadge variant='neutral' copyable={false}>
                    {t('Not checked')}
                  </StatusBadge>
                </dt>
                <dd>
                  {t(
                    'In Alipay Open Platform, confirm website payments are active and the seller ID matches the receiving account.'
                  )}
                </dd>
              </div>
              {manual ? (
                <div className='space-y-1 pt-3'>
                  <dt className='text-foreground flex flex-wrap items-center gap-2 font-medium'>
                    {t('Settlement mode')}
                    <StatusBadge variant='neutral' copyable={false}>
                      {t('Manual review')}
                    </StatusBadge>
                  </dt>
                  <dd>
                    {t(
                      'Customers pay through Alipay. Use Billing History to verify the Alipay transaction and credit the order.'
                    )}
                  </dd>
                </div>
              ) : (
                <div className='space-y-1 pt-3'>
                  <dt className='text-foreground flex flex-wrap items-center gap-2 font-medium'>
                    {t('Payment callback')}
                    <StatusBadge
                      variant={callbackConfigured ? 'neutral' : 'warning'}
                      copyable={false}
                    >
                      {callbackConfigured
                        ? t('HTTPS configured')
                        : t('Not configured')}
                    </StatusBadge>
                  </dt>
                  <dd>
                    {callbackConfigured
                      ? t(
                          'Confirm delivery by checking for a signed notification after a payment.'
                        )
                      : t(
                          'Use a public HTTPS server address or set Callback address on the Epay tab.'
                        )}
                  </dd>
                </div>
              )}
            </dl>
            {!props.paymentEnabled && (
              <p className='mt-3'>
                {t('Alipay payments are disabled in AIVale.')}
              </p>
            )}
          </AlertDescription>
        </Alert>
      )}
    </div>
  )
}
