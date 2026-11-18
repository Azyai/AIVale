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
import { randomUUID } from '@/lib/random-id'
import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { getCurrencyDisplay, getCurrencyLabel } from '@/lib/currency'
import { formatQuota, parseQuotaFromDollars } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { ROLE } from '@/lib/roles'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import { adjustUserQuota } from '../api'
import type { ManageUserQuotaPayload, QuotaAdjustMode } from '../types'

interface UserQuotaDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  userId: number
  currentQuota: number
  targetEnabled?: boolean
  onSuccess: () => void
}

export function UserQuotaDialog(props: UserQuotaDialogProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const operator = useAuthStore((state) => state.auth.user)
  const isRoot = operator?.role === ROLE.SUPER_ADMIN
  const [mode, setMode] = useState<QuotaAdjustMode>('add')
  const [amount, setAmount] = useState('')
  const [loading, setLoading] = useState(false)
  // Preserve the identity after a lost response so an explicit retry cannot
  // debit the same transfer twice. A different amount is a new intent.
  const request = useRef<{
    fingerprint: string
    payload: ManageUserQuotaPayload
  } | null>(null)
  let effectiveMode: QuotaAdjustMode = mode
  if (!isRoot && (mode === 'override' || props.targetEnabled === false)) {
    effectiveMode = props.targetEnabled === false ? 'subtract' : 'add'
  }
  const isReclaim = !isRoot && effectiveMode === 'subtract'
  const { meta: currencyMeta } = getCurrencyDisplay()
  const currencyLabel = getCurrencyLabel()
  const tokensOnly = currencyMeta.kind === 'tokens'
  const amountValue = Number(amount)
  const quotaValue = parseQuotaFromDollars(amountValue)
  const validAmount =
    amount.trim() !== '' &&
    Number.isFinite(amountValue) &&
    Number.isSafeInteger(quotaValue) &&
    (effectiveMode === 'override' || (amountValue > 0 && quotaValue > 0))
  const exceedsBalance =
    !isRoot &&
    validAmount &&
    quotaValue > (isReclaim ? props.currentQuota : (operator?.quota ?? 0))
  const canSubmit = validAmount && !exceedsBalance && !loading && !!operator
  let targetAfter = props.currentQuota + quotaValue
  if (effectiveMode === 'subtract') {
    targetAfter = props.currentQuota - quotaValue
  }
  if (effectiveMode === 'override') targetAfter = quotaValue
  const operatorAfter =
    (operator?.quota ?? 0) + (isReclaim ? quotaValue : -quotaValue)
  let successMessage = 'Quota adjusted successfully'
  let description = 'Select an operation mode and enter the amount'
  let confirmLabel = 'Confirm'
  if (!isRoot) {
    successMessage = isReclaim
      ? 'Funds reclaimed successfully'
      : 'Funds allocated successfully'
    description = isReclaim
      ? 'Reclaimed funds are deducted from this subordinate account and returned to your wallet.'
      : 'The allocated amount is deducted from your wallet and credited to this subordinate account.'
    confirmLabel = isReclaim ? 'Confirm reclaim' : 'Confirm allocation'
  }

  const handleConfirm = async () => {
    if (!canSubmit) return
    const fingerprint = `${operator.id}:${props.userId}:${effectiveMode}:${quotaValue}`
    if (request.current?.fingerprint !== fingerprint) {
      request.current = {
        fingerprint,
        payload: {
          id: props.userId,
          action: 'add_quota',
          mode: effectiveMode,
          value: quotaValue,
          request_id: randomUUID(),
        },
      }
    }
    setLoading(true)
    try {
      const result = requireServerSuccess(
        await adjustUserQuota(request.current.payload)
      )
      if (!result.data) throw new Error(t('Failed to adjust quota'))
      const current = useAuthStore.getState().auth.user
      if (
        current?.id === operator.id &&
        !isRoot &&
        typeof result.data.source_after === 'number'
      ) {
        useAuthStore
          .getState()
          .auth.setUser({ ...current, quota: result.data.source_after })
      }
      request.current = null
      void queryClient.invalidateQueries({ queryKey: ['fund-transfers'] })
      toast.success(t(successMessage))
      setAmount('')
      setMode('add')
      props.onOpenChange(false)
      props.onSuccess()
      // Refresh the account independently; a refresh error must not relabel a
      // completed transfer as failed and encourage another allocation.
      void api
        .get('/api/user/self')
        .then((response) => {
          const latest = requireServerSuccess(response.data)
          if (
            latest.data &&
            useAuthStore.getState().auth.user?.id === operator.id
          ) {
            useAuthStore.getState().auth.setUser(latest.data)
          }
        })
        .catch((error) =>
          handleServerError(error, t('Failed to refresh account balance'))
        )
    } catch (error) {
      handleServerError(error, t('Failed to adjust quota'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!loading) props.onOpenChange(open)
      }}
      title={t(isRoot ? 'Adjust Quota' : 'Manage funds')}
      description={t(description)}
      contentHeight='auto'
      bodyClassName='space-y-4'
      footer={
        <>
          <Button
            variant='outline'
            disabled={loading}
            onClick={() => props.onOpenChange(false)}
          >
            {t('Cancel')}
          </Button>
          <Button onClick={handleConfirm} disabled={!canSubmit}>
            {loading ? t('Processing...') : t(confirmLabel)}
          </Button>
        </>
      }
    >
      {!isRoot && (
        <p className='text-sm'>
          {t('Your available balance')}:{' '}
          <strong>{formatQuota(operator?.quota ?? 0)}</strong>
          {validAmount && <> → {formatQuota(operatorAfter)}</>}
        </p>
      )}
      <p className='text-muted-foreground text-sm'>
        {isRoot
          ? t('Current quota')
          : t('Subordinate account #{{id}} balance', { id: props.userId })}
        : {formatQuota(props.currentQuota)}
        {validAmount && <> → {formatQuota(targetAfter)}</>}
      </p>
      {isRoot ? (
        <div className='space-y-2'>
          <Label>{t('Mode')}</Label>
          <div className='flex flex-wrap gap-2'>
            {(['add', 'subtract', 'override'] as const).map((operation) => (
              <Button
                key={operation}
                type='button'
                variant={mode === operation ? 'default' : 'outline'}
                size='sm'
                aria-pressed={mode === operation}
                disabled={loading}
                onClick={() => {
                  setMode(operation)
                  setAmount('')
                }}
              >
                {t(
                  { add: 'Add', subtract: 'Subtract', override: 'Override' }[
                    operation
                  ]
                )}
              </Button>
            ))}
          </div>
        </div>
      ) : (
        <div className='space-y-2'>
          <Label>{t('Operation')}</Label>
          <div className='flex flex-wrap gap-2'>
            {(['add', 'subtract'] as const).map((operation) => (
              <Button
                key={operation}
                type='button'
                size='sm'
                variant={effectiveMode === operation ? 'default' : 'outline'}
                aria-pressed={effectiveMode === operation}
                disabled={
                  loading ||
                  (operation === 'add' && props.targetEnabled === false)
                }
                onClick={() => {
                  setMode(operation)
                  setAmount('')
                }}
              >
                {t(operation === 'add' ? 'Allocate funds' : 'Reclaim funds')}
              </Button>
            ))}
          </div>
          {props.targetEnabled === false && (
            <p className='text-muted-foreground text-sm'>
              {t(
                'This account is disabled. You can reclaim its remaining funds; enable the account before allocating more.'
              )}
            </p>
          )}
        </div>
      )}
      <div className='space-y-2'>
        <Label htmlFor='allocation-amount'>
          {t('Amount')} ({currencyLabel})
        </Label>
        <Input
          id='allocation-amount'
          type='number'
          step={tokensOnly ? 1 : 0.000001}
          min={effectiveMode === 'override' ? undefined : 0}
          placeholder={
            tokensOnly
              ? t('Enter amount in tokens')
              : t('Enter amount in {{currency}}', { currency: currencyLabel })
          }
          value={amount}
          disabled={loading}
          aria-invalid={exceedsBalance}
          aria-describedby={exceedsBalance ? 'allocation-error' : undefined}
          onChange={(event) => setAmount(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void handleConfirm()
            }
          }}
        />
        {exceedsBalance && (
          <p
            id='allocation-error'
            role='alert'
            className='text-destructive text-sm'
          >
            {t(
              isReclaim
                ? 'The amount exceeds the subordinate account balance.'
                : 'The amount exceeds your available balance.'
            )}
          </p>
        )}
        {!isRoot && validAmount && !exceedsBalance && (
          <p className='text-sm' aria-live='polite'>
            {isReclaim
              ? t(
                  'Return {{amount}} from subordinate account #{{id}} to your wallet.',
                  { amount: formatQuota(quotaValue), id: props.userId }
                )
              : t(
                  'Allocate {{amount}} from your wallet to subordinate account #{{id}}.',
                  { amount: formatQuota(quotaValue), id: props.userId }
                )}
          </p>
        )}
      </div>
    </Dialog>
  )
}
