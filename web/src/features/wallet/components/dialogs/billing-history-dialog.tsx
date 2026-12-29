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
import {
  Search,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { CopyButton } from '@/components/copy-button'
import { Dialog } from '@/components/dialog'
import { StatusBadge } from '@/components/status-badge'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { formatCurrencyFromUSD } from '@/lib/currency'
import { formatNumber } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import {
  getDirectPaymentStatus,
  inspectAlipayOrder,
  isApiSuccess,
} from '../../api'
import { ALIPAY_MANUAL_SETTLEMENT_PROVIDER } from '../../constants'
import { useBillingHistory } from '../../hooks/use-billing-history'
import {
  getStatusConfig,
  getPaymentMethodName,
  formatTimestamp,
} from '../../lib/billing'
import { formatCurrency } from '../../lib/format'
import { isDirectPayment } from '../../lib/payment'
import type { AlipayOrderInspection, TopupRecord } from '../../types'
import { DirectWalletCredit } from './direct-wallet-credit'

const localVerificationProvider = 'alipay_local_verification'

interface BillingHistoryDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onBalanceRefreshed?: () => void
  initialKeyword?: string
}

export function BillingHistoryDialog({
  open,
  onOpenChange,
  onBalanceRefreshed,
  initialKeyword,
}: BillingHistoryDialogProps) {
  const { t } = useTranslation()
  const providerTradeInput = useId()
  const {
    records,
    total,
    page,
    pageSize,
    keyword,
    loading,
    completing,
    isPlatformAdmin,
    userId,
    handlePageChange,
    handlePageSizeChange,
    handleSearch,
    handleCompleteOrder,
    refresh,
  } = useBillingHistory({ enabled: open, initialKeyword })
  const [checkingOrder, setCheckingOrder] = useState<string | null>(null)
  const [inspection, setInspection] = useState<{
    userId: number
    tradeNo: string
    result: AlipayOrderInspection
  } | null>(null)
  const inspectionLabels = {
    created: t('Created in AIVale'),
    unpaid: t('Awaiting Alipay payment'),
    paid: t('Alipay payment confirmed'),
    closed: t('Alipay order closed'),
    settled: t('Credited to wallet'),
  }

  const [pendingCompletion, setPendingCompletion] = useState<{
    userId: number | undefined
    order: TopupRecord
  } | null>(null)
  const [providerTradeNo, setProviderTradeNo] = useState('')
  const confirmOrder =
    open && isPlatformAdmin && pendingCompletion?.userId === userId
      ? pendingCompletion?.order
      : undefined
  const manualReview =
    confirmOrder?.payment_provider === ALIPAY_MANUAL_SETTLEMENT_PROVIDER
  const providerReference = providerTradeNo.trim()
  const invalidReference =
    providerReference.length > 0 &&
    !/^[0-9a-zA-Z_-]{1,64}$/.test(providerReference)
  const { copyToClipboard, copiedText } = useCopyToClipboard({ notify: false })

  useEffect(() => {
    setPendingCompletion(null)
    setProviderTradeNo('')
    setInspection(null)
  }, [isPlatformAdmin, open, userId])

  const totalPages = Math.ceil(total / pageSize)

  const handleConfirmComplete = async () => {
    if (
      confirmOrder &&
      !completing &&
      !(manualReview && (!providerReference || invalidReference))
    ) {
      const review = manualReview
        ? { provider_trade_no: providerReference }
        : undefined
      const success = await handleCompleteOrder(confirmOrder.trade_no, review)
      if (success) {
        setPendingCompletion(null)
        if (manualReview && confirmOrder.user_id === userId) {
          onBalanceRefreshed?.()
        }
      }
    }
  }

  const checkOrder = async (tradeNo: string, paymentProvider?: string) => {
    setCheckingOrder(tradeNo)
    try {
      const result = await getDirectPaymentStatus(tradeNo)
      if (useAuthStore.getState().auth.user?.id !== userId) return
      if (!isApiSuccess(result) || !result.data) {
        handleServerError(result, t('Could not check payment status'))
        return
      }
      if (result.data.status === 'pending') {
        toast.info(
          result.data.manual_settlement ||
            paymentProvider === ALIPAY_MANUAL_SETTLEMENT_PROVIDER
            ? t('Awaiting administrator review')
            : t('Waiting for payment confirmation')
        )
      } else {
        await refresh()
        if (
          result.data.status === 'success' &&
          paymentProvider !== localVerificationProvider &&
          useAuthStore.getState().auth.user?.id === userId
        ) {
          onBalanceRefreshed?.()
        }
      }
    } catch (error) {
      if (useAuthStore.getState().auth.user?.id === userId) {
        handleServerError(error, t('Could not check payment status'))
      }
    } finally {
      setCheckingOrder(null)
    }
  }

  const inspectOrder = async (tradeNo: string) => {
    if (!userId || !isPlatformAdmin || checkingOrder) return
    const isCurrentOperator = () => {
      const actor = useAuthStore.getState().auth.user
      return actor?.id === userId && actor.role === ROLE.SUPER_ADMIN
    }
    if (!isCurrentOperator()) return
    setCheckingOrder(tradeNo)
    setInspection(null)
    try {
      const response = await inspectAlipayOrder(tradeNo)
      if (!isCurrentOperator()) return
      if (
        isApiSuccess(response) &&
        response.data &&
        Object.hasOwn(inspectionLabels, response.data.status)
      ) {
        setInspection({ userId, tradeNo, result: response.data })
      } else {
        handleServerError(response, t('Could not check Alipay status'))
      }
    } catch (error) {
      if (isCurrentOperator()) {
        handleServerError(error, t('Could not check Alipay status'))
      }
    } finally {
      setCheckingOrder(null)
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={onOpenChange}
        title={t('Billing History')}
        description={t(
          'View your topup transaction records and payment history'
        )}
        contentClassName='flex max-h-(--dialog-available-height) flex-col max-sm:w-screen max-sm:max-w-none max-sm:rounded-none max-sm:p-4 sm:max-w-4xl'
        contentHeight='auto'
        bodyClassName='space-y-3'
      >
        <div className='min-h-0 space-y-3'>
          {/* Search and Filter Bar */}
          <div className='flex items-center gap-2'>
            <div className='relative flex-1'>
              <Search className='text-muted-foreground absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2' />
              <Input
                placeholder={t('Search by order number...')}
                value={keyword}
                onChange={(e) => handleSearch(e.target.value)}
                className='h-9 pl-10'
              />
            </div>
            <Button
              variant='outline'
              size='icon'
              aria-label={t('Refresh order history')}
              disabled={loading}
              onClick={() => void refresh()}
            >
              <RefreshCw className='size-4' aria-hidden='true' />
            </Button>
            <Select
              items={[
                { value: '10', label: t('10 / page') },
                { value: '20', label: t('20 / page') },
                { value: '50', label: t('50 / page') },
                { value: '100', label: t('100 / page') },
              ]}
              value={pageSize.toString()}
              onValueChange={(value) =>
                value !== null && handlePageSizeChange(Number.parseInt(value))
              }
            >
              <SelectTrigger className='h-9 w-[92px] sm:w-32'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                <SelectGroup>
                  <SelectItem value='10'>{t('10 / page')}</SelectItem>
                  <SelectItem value='20'>{t('20 / page')}</SelectItem>
                  <SelectItem value='50'>{t('50 / page')}</SelectItem>
                  <SelectItem value='100'>{t('100 / page')}</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          {/* Records List */}
          <div className='max-h-[min(54vh,520px)] overflow-y-auto pr-1'>
            {loading && (
              <div className='space-y-3'>
                {['first', 'second', 'third', 'fourth', 'fifth'].map(
                  (placeholder) => (
                    <div
                      key={placeholder}
                      className='rounded-lg border p-3 sm:p-4'
                    >
                      <div className='flex items-start justify-between'>
                        <div className='flex-1 space-y-2'>
                          <Skeleton className='h-4 w-48' />
                          <Skeleton className='h-3 w-32' />
                        </div>
                        <Skeleton className='h-5 w-16' />
                      </div>
                      <div className='mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4'>
                        <Skeleton className='h-3 w-full' />
                        <Skeleton className='h-3 w-full' />
                        <Skeleton className='h-3 w-full' />
                      </div>
                    </div>
                  )
                )}
              </div>
            )}
            {!loading && records.length === 0 && (
              <div className='text-muted-foreground flex min-h-40 flex-col items-center justify-center py-10 text-center'>
                <p className='text-sm font-medium'>
                  {t('No billing records found')}
                </p>
                <p className='mt-1 text-xs'>
                  {keyword
                    ? t('Try adjusting your search')
                    : t('Your transaction history will appear here')}
                </p>
              </div>
            )}
            {!loading && records.length > 0 && (
              <div className='space-y-3'>
                {records.map((record) => {
                  const statusConfig = getStatusConfig(record.status)
                  const verification =
                    record.payment_provider === 'alipay_sandbox' ||
                    record.payment_provider === localVerificationProvider
                  const creditQuota = verification
                    ? 0
                    : record.direct_credit_quota
                  const manual =
                    record.payment_provider ===
                    ALIPAY_MANUAL_SETTLEMENT_PROVIDER
                  const result =
                    isPlatformAdmin &&
                    inspection?.userId === userId &&
                    inspection?.tradeNo === record.trade_no
                      ? inspection.result
                      : undefined
                  return (
                    <div
                      key={record.id}
                      className='rounded-lg border p-3 sm:p-4'
                    >
                      {/* Header Row */}
                      <div className='flex items-start justify-between gap-2'>
                        <div className='flex-1 space-y-1'>
                          <div className='flex min-w-0 items-center gap-2'>
                            <code className='text-foreground truncate font-mono text-sm'>
                              {record.trade_no}
                            </code>
                            <Button
                              variant='ghost'
                              size='sm'
                              className='h-5 w-5 p-0'
                              onClick={() => copyToClipboard(record.trade_no)}
                            >
                              {copiedText === record.trade_no ? (
                                <Check className='h-3 w-3' />
                              ) : (
                                <Copy className='h-3 w-3' />
                              )}
                            </Button>
                            {isPlatformAdmin && record.user_id != null && (
                              <StatusBadge
                                label={`${t('User ID')}: ${record.user_id}`}
                                variant='neutral'
                                size='sm'
                                copyText={String(record.user_id)}
                              />
                            )}
                          </div>
                          <div className='text-muted-foreground text-xs'>
                            {formatTimestamp(record.create_time)}
                          </div>
                          {record.status === 'success' &&
                            !!record.complete_time && (
                              <div className='text-muted-foreground text-xs'>
                                {t('Credited on {{time}}', {
                                  time: formatTimestamp(record.complete_time),
                                })}
                              </div>
                            )}
                        </div>
                        <StatusBadge
                          label={
                            manual && record.status === 'pending'
                              ? t('Awaiting administrator review')
                              : t(statusConfig.label)
                          }
                          variant={statusConfig.variant}
                          showDot
                          copyable={false}
                        />
                      </div>

                      {/* Details Grid */}
                      <div className='mt-3 grid grid-cols-2 gap-3 sm:mt-4 sm:grid-cols-3 sm:gap-4'>
                        <div className='space-y-1'>
                          <Label className='text-muted-foreground text-xs'>
                            {t('Payment Method')}
                          </Label>
                          <div className='text-sm font-medium'>
                            {getPaymentMethodName(record.payment_method, t)}
                            {record.payment_provider === 'alipay_sandbox' &&
                              ` · ${t('Sandbox mode')}`}
                            {record.payment_provider ===
                              localVerificationProvider &&
                              ` · ${t('Local payment verification')}`}
                          </div>
                        </div>
                        <div className='space-y-1'>
                          <Label className='text-muted-foreground text-xs'>
                            {t('Amount')}
                          </Label>
                          <div className='text-sm font-semibold'>
                            {creditQuota === undefined ? (
                              formatCurrencyFromUSD(record.amount, {
                                digitsLarge: 2,
                                digitsSmall: 2,
                                abbreviate: false,
                              })
                            ) : (
                              <DirectWalletCredit quota={creditQuota} />
                            )}
                          </div>
                        </div>
                        <div className='space-y-1'>
                          <Label className='text-muted-foreground text-xs'>
                            {t('Payment')}
                          </Label>
                          <div className='text-sm font-semibold text-red-600'>
                            {isDirectPayment(record.payment_method)
                              ? formatCurrency(record.money, 'CNY')
                              : formatNumber(record.money)}
                          </div>
                        </div>
                      </div>

                      {result && (
                        <div
                          role='status'
                          className='bg-muted/40 mt-3 flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm'
                        >
                          <StatusBadge
                            variant={
                              result.status === 'paid' ||
                              result.status === 'settled'
                                ? 'success'
                                : 'neutral'
                            }
                            copyable={false}
                          >
                            {inspectionLabels[result.status]}
                          </StatusBadge>
                          {result.provider_trade_no && (
                            <>
                              <span>{t('Alipay transaction number')}</span>
                              <code className='break-all'>
                                {result.provider_trade_no}
                              </code>
                              <CopyButton
                                value={result.provider_trade_no}
                                className='size-6'
                              />
                            </>
                          )}
                        </div>
                      )}

                      {/* Admin Actions */}
                      {record.user_id === userId &&
                        record.status === 'pending' &&
                        isDirectPayment(record.payment_method) && (
                          <div className='mt-4 flex justify-end'>
                            <Button
                              size='sm'
                              variant='outline'
                              disabled={checkingOrder !== null}
                              onClick={() =>
                                checkOrder(
                                  record.trade_no,
                                  record.payment_provider
                                )
                              }
                            >
                              {checkingOrder === record.trade_no
                                ? t('Checking payment status...')
                                : t(
                                    manual
                                      ? 'Refresh order status'
                                      : 'Check payment status'
                                  )}
                            </Button>
                          </div>
                        )}
                      {isPlatformAdmin &&
                        record.status === 'pending' &&
                        (manual || !isDirectPayment(record.payment_method)) && (
                          <div className='mt-4 flex flex-wrap justify-end gap-2'>
                            {manual && (
                              <Button
                                size='sm'
                                variant='outline'
                                disabled={checkingOrder !== null || completing}
                                onClick={() =>
                                  void inspectOrder(record.trade_no)
                                }
                              >
                                {checkingOrder === record.trade_no
                                  ? t('Checking payment status...')
                                  : t('Check Alipay status')}
                              </Button>
                            )}
                            <Button
                              size='sm'
                              variant='outline'
                              onClick={() => {
                                setProviderTradeNo(
                                  result?.status === 'paid'
                                    ? (result.provider_trade_no ?? '')
                                    : ''
                                )
                                setPendingCompletion({
                                  userId,
                                  order: record,
                                })
                              }}
                              disabled={completing}
                            >
                              {t(
                                manual ? 'Review and credit' : 'Complete Order'
                              )}
                            </Button>
                          </div>
                        )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Pagination */}
          {!loading && records.length > 0 && (
            <div className='flex flex-col items-center gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between'>
              <div className='text-muted-foreground text-xs sm:text-sm'>
                {t('Showing')} {(page - 1) * pageSize + 1}-
                {Math.min(page * pageSize, total)} {t('of')} {total}
              </div>
              <div className='flex items-center gap-2'>
                <Button
                  variant='outline'
                  size='sm'
                  aria-label={t('Previous')}
                  onClick={() => handlePageChange(page - 1)}
                  disabled={page <= 1}
                  className='h-8 w-8 p-0'
                >
                  <ChevronLeft className='h-4 w-4' />
                </Button>
                <div className='text-muted-foreground flex items-center gap-1 text-sm'>
                  <span className='font-medium'>{page}</span>
                  <span>/</span>
                  <span>{totalPages}</span>
                </div>
                <Button
                  variant='outline'
                  size='sm'
                  aria-label={t('Next')}
                  onClick={() => handlePageChange(page + 1)}
                  disabled={page >= totalPages}
                  className='h-8 w-8 p-0'
                >
                  <ChevronRight className='h-4 w-4' />
                </Button>
              </div>
            </div>
          )}
        </div>
      </Dialog>

      {/* Confirm Complete Order Dialog */}
      <AlertDialog
        open={!!confirmOrder}
        onOpenChange={(open) => {
          if (!open && !(manualReview && completing)) setPendingCompletion(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t(manualReview ? 'Review and credit' : 'Complete Order')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {manualReview
                ? t(
                    'Find this order in the company Alipay account. AIVale credits the wallet after Alipay confirms that the order, recipient and amount match.'
                  )
                : t(
                    'Are you sure you want to manually complete this order? The user will be credited with the corresponding quota.'
                  )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {manualReview && confirmOrder && (
            <div className='space-y-4'>
              <dl className='bg-muted/40 grid gap-2 rounded-lg p-3 text-sm'>
                <div className='flex flex-wrap justify-between gap-1'>
                  <dt>{t('Order Number')}</dt>
                  <dd className='flex min-w-0 items-center gap-1 font-mono break-all'>
                    {confirmOrder.trade_no}
                    <CopyButton
                      value={confirmOrder.trade_no}
                      className='size-6'
                    />
                  </dd>
                </div>
                <div className='flex justify-between gap-2'>
                  <dt>{t('User ID')}</dt>
                  <dd className='tabular-nums'>{confirmOrder.user_id}</dd>
                </div>
                <div className='flex justify-between gap-2'>
                  <dt>{t('Payment')}</dt>
                  <dd className='font-semibold tabular-nums'>
                    {formatCurrency(confirmOrder.money, 'CNY')}
                  </dd>
                </div>
              </dl>
              <div className='space-y-2'>
                <Label htmlFor={providerTradeInput}>
                  {t('Alipay transaction number')}
                </Label>
                <Input
                  id={providerTradeInput}
                  value={providerTradeNo}
                  onChange={(event) => setProviderTradeNo(event.target.value)}
                  autoComplete='off'
                  spellCheck={false}
                  maxLength={64}
                  required
                  disabled={completing}
                  aria-invalid={invalidReference}
                  aria-describedby={
                    invalidReference ? `${providerTradeInput}-error` : undefined
                  }
                />
                {invalidReference && (
                  <p
                    id={`${providerTradeInput}-error`}
                    className='text-destructive text-sm'
                  >
                    {t('Use letters, numbers, hyphens or underscores.')}
                  </p>
                )}
              </div>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={completing}>
              {t('Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                if (manualReview) event.preventDefault()
                void handleConfirmComplete()
              }}
              disabled={
                completing ||
                (manualReview && (!providerReference || invalidReference))
              }
            >
              {completing
                ? t('Processing...')
                : t(manualReview ? 'Review and credit' : 'Confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
