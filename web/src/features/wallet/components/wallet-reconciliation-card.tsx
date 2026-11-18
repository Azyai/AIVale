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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { StaticDataTable } from '@/components/data-table'
import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { TitledCard } from '@/components/ui/titled-card'
import { api } from '@/lib/api'
import { getCurrencyLabel } from '@/lib/currency'
import { formatQuota, parseQuotaFromDollars } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { ROLE } from '@/lib/roles'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import {
  walletTransitionReason,
  walletTransitionSource,
} from '../lib/wallet-transition-labels'
import type { UserWalletData } from '../types'

interface PendingTransition {
  id: number
  user_id: number
  source_type: string
  source_id: number
  reason: string
}
interface ReviewPage {
  items: PendingTransition[]
  total: number
  page_size: number
}

export function WalletReconciliationCard({
  onBalanceRefreshed,
}: {
  onBalanceRefreshed?: (user: UserWalletData) => void
}) {
  const { t } = useTranslation()
  const user = useAuthStore((state) => state.auth.user)
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<PendingTransition | null>(null)
  const [amount, setAmount] = useState('')
  const [recipient, setRecipient] = useState('')
  const isRoot = user?.role === ROLE.SUPER_ADMIN
  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['wallet-reconciliation', user?.id, page],
    enabled: isRoot,
    queryFn: async () => {
      const response = await api.get('/api/wallet-transitions', {
        params: { status: 'review', page },
      })
      return requireServerSuccess(response.data).data as ReviewPage
    },
  })
  const resolve = useMutation({
    mutationFn: async (input: {
      id: number
      amount: number
      recipient_user_id?: number
    }) => {
      const response = await api.post(
        `/api/wallet-transitions/${input.id}/resolve`,
        {
          amount: input.amount,
          ...(input.recipient_user_id
            ? { recipient_user_id: input.recipient_user_id }
            : {}),
        }
      )
      return requireServerSuccess(response.data)
    },
    onSuccess: () => {
      toast.success(t('Historical entitlement reconciled'))
      setSelected(null)
      setAmount('')
      setRecipient('')
      void queryClient.invalidateQueries({
        queryKey: ['wallet-reconciliation'],
      })
      void queryClient.invalidateQueries({ queryKey: ['wallet-transitions'] })
      void api
        .get('/api/user/self')
        .then((response) => {
          const result = requireServerSuccess(response.data)
          if (
            result.data?.id === user?.id &&
            useAuthStore.getState().auth.user?.id === user?.id
          ) {
            useAuthStore.getState().auth.setUser(result.data)
            onBalanceRefreshed?.(result.data as UserWalletData)
          }
        })
        .catch((error) =>
          handleServerError(error, t('Failed to refresh account balance'))
        )
    },
  })
  if (!isRoot) return null
  const quota = parseQuotaFromDollars(Number(amount))
  const validAmount =
    amount.trim() !== '' &&
    Number.isFinite(Number(amount)) &&
    Number(amount) >= 0 &&
    Number.isSafeInteger(quota) &&
    quota >= 0
  const isTaskFunding = selected?.source_type === 'task_funding'
  const validRecipient =
    !isTaskFunding ||
    (recipient.trim() !== '' &&
      Number.isSafeInteger(Number(recipient)) &&
      Number(recipient) > 0)
  return (
    <TitledCard
      title={t('Historical entitlement reconciliation')}
      description={t(
        'Verify the original funding account before reconciling historical balances or task refunds.'
      )}
      disableHoverEffect
      contentClassName='space-y-4'
    >
      <p className='text-muted-foreground text-sm'>
        {t(
          'If automatic renewals were enabled, review and stop them in the payment provider dashboard first.'
        )}
      </p>
      {isError ? (
        <div role='alert'>
          <p>{t('Failed to load')}</p>
          <Button variant='outline' onClick={() => void refetch()}>
            {t('Retry')}
          </Button>
        </div>
      ) : (
        <StaticDataTable
          data={data?.items ?? []}
          getRowKey={(item) => item.id}
          emptyContent={
            isLoading
              ? t('Loading...')
              : t('No entitlements awaiting reconciliation')
          }
          columns={[
            {
              id: 'user',
              header: t('User ID'),
              cell: (item) => `#${item.user_id}`,
            },
            {
              id: 'source',
              header: t('Source'),
              cell: (item) =>
                `${walletTransitionSource(item.source_type, t)} #${item.source_id}`,
            },
            {
              id: 'reason',
              header: t('Reason'),
              cell: (item) => (
                <span className='block max-w-96 min-w-40 whitespace-normal'>
                  {walletTransitionReason(item.reason, t)}
                </span>
              ),
            },
            {
              id: 'action',
              header: t('Action'),
              cell: (item) => (
                <Button
                  size='sm'
                  variant='outline'
                  onClick={() => {
                    setSelected(item)
                    setAmount('')
                    setRecipient('')
                    resolve.reset()
                  }}
                >
                  {t('Reconcile')}
                </Button>
              ),
            },
          ]}
        />
      )}
      <div className='flex flex-wrap justify-end gap-2'>
        <Button
          size='sm'
          variant='outline'
          disabled={page <= 1 || isFetching}
          onClick={() => setPage((value) => value - 1)}
        >
          {t('Previous')}
        </Button>
        <span className='self-center text-sm'>
          {t('Page {{page}}', { page })}
        </span>
        <Button
          size='sm'
          variant='outline'
          disabled={
            isFetching || !data || page * (data.page_size || 50) >= data.total
          }
          onClick={() => setPage((value) => value + 1)}
        >
          {t('Next')}
        </Button>
      </div>
      <Dialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open && !resolve.isPending) setSelected(null)
        }}
        title={t('Confirm historical entitlement')}
        description={
          isTaskFunding
            ? t(
                'Wait for the task to finish, then verify the original payer and refund amount. The confirmed amount returns to that account; remaining reserved funds count as task usage. Enter 0 when no refund is due.'
              )
            : t(
                'Confirm the reconciled amount before crediting user #{{id}}. This completes the original record without creating another entitlement.',
                { id: selected?.user_id }
              )
        }
        contentHeight='auto'
        bodyClassName='space-y-4'
        footer={
          <>
            <Button
              variant='outline'
              disabled={resolve.isPending}
              onClick={() => setSelected(null)}
            >
              {t('Cancel')}
            </Button>
            <Button
              disabled={!validAmount || !validRecipient || resolve.isPending}
              onClick={() => {
                if (selected && validAmount && validRecipient) {
                  resolve.mutate({
                    id: selected.id,
                    amount: quota,
                    ...(isTaskFunding
                      ? { recipient_user_id: Number(recipient) }
                      : {}),
                  })
                }
              }}
            >
              {t('Confirm and credit wallet')}
            </Button>
          </>
        }
      >
        {isTaskFunding && (
          <div className='space-y-2'>
            <Label htmlFor='reconciliation-recipient'>
              {t('Verified original payer ID')}
            </Label>
            <Input
              id='reconciliation-recipient'
              type='number'
              min={1}
              step={1}
              value={recipient}
              disabled={resolve.isPending}
              onChange={(event) => setRecipient(event.target.value)}
            />
            <p className='text-muted-foreground text-sm'>
              {t(
                'Request user #{{id}} is not necessarily the original payer. Verify the payment records before continuing.',
                { id: selected?.user_id }
              )}
            </p>
          </div>
        )}
        <div className='space-y-2'>
          <Label htmlFor='reconciliation-amount'>
            {t('Confirmed amount')} ({getCurrencyLabel()})
          </Label>
          <Input
            id='reconciliation-amount'
            type='number'
            min={0}
            step='any'
            value={amount}
            disabled={resolve.isPending}
            onChange={(event) => setAmount(event.target.value)}
          />
          {validAmount && (
            <p className='text-muted-foreground text-sm'>
              {t('Credit amount')}: {formatQuota(quota)}
            </p>
          )}
        </div>
        {resolve.isError && (
          <p role='alert' className='text-destructive text-sm'>
            {t(
              'Reconciliation failed. Verify the account and amount, then retry.'
            )}
          </p>
        )}
      </Dialog>
    </TitledCard>
  )
}
