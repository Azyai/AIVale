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
import { useQuery } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Dialog } from '@/components/dialog'
import { Button, buttonVariants } from '@/components/ui/button'

import { getDirectPaymentStatus, isApiSuccess } from '../../api'
import { formatCurrency } from '../../lib/format'
import type { DirectPaymentCheckout } from '../../types'

const pollingDuration = 10 * 60_000

interface DirectPaymentDialogProps {
  checkout: DirectPaymentCheckout
  onClose: () => void
  onPaid: () => void
  onViewOrder?: (tradeNo: string) => void
}

export function DirectPaymentDialog(props: DirectPaymentDialogProps) {
  const { t } = useTranslation()
  const [pollUntil] = useState(() => Date.now() + pollingDuration)
  const checkout = props.checkout
  const status = useQuery({
    queryKey: ['direct-payment-status', checkout.trade_no],
    queryFn: async ({ signal }) => {
      const response = await getDirectPaymentStatus(checkout.trade_no, signal)
      if (!isApiSuccess(response) || !response.data) {
        throw new Error('Unable to confirm payment status')
      }
      return response.data.status
    },
    retry: false,
    refetchInterval: (query) => {
      const latest = query.state.data
      return (!latest || latest === 'pending') && Date.now() < pollUntil
        ? 5000
        : false
    },
    gcTime: 0,
  })

  const paid = status.data === 'success'
  const finished = paid || status.data === 'failed' || status.data === 'expired'
  const creditsWallet = !checkout.sandbox && !checkout.local_verification
  const manual = checkout.manual_settlement === true
  const onPaid = props.onPaid
  useEffect(() => {
    if (paid && creditsWallet) onPaid()
  }, [paid, onPaid, creditsWallet])

  let statusLabel = manual
    ? t('Awaiting administrator review')
    : t('Waiting for payment confirmation')
  if (paid) {
    if (checkout.local_verification) {
      statusLabel = t(
        'Alipay confirmed the payment. Your wallet balance stays unchanged.'
      )
    } else {
      statusLabel = checkout.sandbox
        ? t('Sandbox payment verified')
        : t('Payment received. Wallet balance updated.')
    }
  } else if (finished) {
    statusLabel = t('Payment closed. Create a new order to try again.')
  } else if (status.isError) {
    statusLabel = t(
      'Payment status is unavailable. Check again if you have already paid.'
    )
  }

  let description = t(
    'Balance is added after the payment provider confirms your order.'
  )
  if (checkout.local_verification) {
    description = t(
      'This test uses real money. Your wallet balance stays unchanged.'
    )
  } else if (checkout.sandbox) {
    description = t('Sandbox payments do not add wallet balance.')
  } else if (manual) {
    description = t(
      'Pay through Alipay, then keep your AIVale order number. An administrator checks the payment before crediting your wallet.'
    )
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
      title={checkout.code_url ? t('Pay with WeChat') : t('Pay with Alipay')}
      description={description}
      contentHeight='auto'
      contentClassName='sm:max-w-md'
      footerClassName='grid grid-cols-2 gap-2 sm:flex'
      footer={
        <>
          {props.onViewOrder && (
            <Button
              variant='outline'
              onClick={() => props.onViewOrder?.(checkout.trade_no)}
            >
              {t('View order in history')}
            </Button>
          )}
          {!finished && (
            <Button
              variant='outline'
              onClick={() => status.refetch()}
              disabled={status.isFetching}
            >
              {manual ? t('Refresh order status') : t('Check payment status')}
            </Button>
          )}
          <Button
            variant={finished ? 'default' : 'ghost'}
            onClick={props.onClose}
          >
            {t('Close')}
          </Button>
        </>
      }
    >
      <div className='space-y-4'>
        {checkout.amount_cents !== undefined && (
          <div className='flex items-baseline justify-between gap-3 border-b pb-3'>
            <span className='text-muted-foreground text-sm'>
              {t('You Pay')}
            </span>
            <strong className='text-xl tabular-nums'>
              {formatCurrency(checkout.amount_cents / 100, 'CNY')}
            </strong>
          </div>
        )}
        {!finished && checkout.code_url && (
          <div className='flex flex-col items-center gap-2'>
            <QRCodeSVG
              value={checkout.code_url}
              size={176}
              marginSize={4}
              title={t('WeChat Pay QR code')}
            />
            <p className='text-muted-foreground text-sm'>
              {t('Scan with WeChat to pay.')}
            </p>
          </div>
        )}
        {!finished && checkout.checkout_url?.startsWith('https://') && (
          <a
            className={buttonVariants()}
            href={checkout.checkout_url}
            target='_blank'
            rel='noopener noreferrer'
          >
            {t('Open Alipay checkout')}
          </a>
        )}
        <p role='status' className='text-sm'>
          {statusLabel}
        </p>
        <div className='flex min-w-0 items-center gap-2'>
          <p className='text-muted-foreground text-xs break-all'>
            {t('Order Number')} {checkout.trade_no}
          </p>
          {manual && (
            <CopyButton value={checkout.trade_no} variant='ghost' size='icon' />
          )}
        </div>
      </div>
    </Dialog>
  )
}
