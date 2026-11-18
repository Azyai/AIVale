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
import { useTranslation } from 'react-i18next'

import { StaticDataTable } from '@/components/data-table'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { TitledCard } from '@/components/ui/titled-card'
import { api } from '@/lib/api'
import { formatQuota, formatTimestampToDate } from '@/lib/format'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import { walletTransitionSource } from '../lib/wallet-transition-labels'

interface WalletTransition {
  id: number
  source_type:
    | 'subscription'
    | 'team_wallet'
    | 'subscription_order'
    | 'task_funding'
  source_id: number
  user_id: number
  recipient_user_id?: number
  amount: number
  status: 'converted' | 'review'
  created_at: number
}

export function WalletTransitionsCard() {
  const { t } = useTranslation()
  const userId = useAuthStore((state) => state.auth.user?.id)
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['wallet-transitions', userId],
    enabled: userId !== undefined,
    queryFn: async () => {
      const response = await api.get('/api/user/self/wallet-transitions')
      return requireServerSuccess(response.data).data as WalletTransition[]
    },
  })
  if (isLoading || (!isError && !data?.length)) return null
  return (
    <TitledCard
      title={t('Wallet transition records')}
      description={t(
        'View converted balances and historical entitlements awaiting review. Reconciled task refunds show the verified recipient account.'
      )}
      disableHoverEffect
      contentClassName='space-y-4'
    >
      {isError ? (
        <div role='alert' className='space-y-2'>
          <p>{t('Unable to load wallet transition records.')}</p>
          <Button variant='outline' onClick={() => void refetch()}>
            {t('Retry')}
          </Button>
        </div>
      ) : (
        <>
          {data?.some((item) => item.status === 'review') && (
            <Alert>
              <AlertDescription>
                {t(
                  'Some historical entitlements require reconciliation. Contact the platform administrator; a pending amount does not mean a zero balance.'
                )}
              </AlertDescription>
            </Alert>
          )}
          <StaticDataTable
            data={data ?? []}
            getRowKey={(item) => item.id}
            columns={[
              {
                id: 'source',
                header: t('Source'),
                cell: (item) =>
                  `${walletTransitionSource(item.source_type, t)} #${item.source_id}`,
              },
              {
                id: 'amount',
                header: t('Amount'),
                cell: (item) =>
                  item.status === 'review'
                    ? t('Pending reconciliation')
                    : formatQuota(item.amount),
              },
              {
                id: 'recipient',
                header: t('Recipient account'),
                cell: (item) =>
                  item.source_type === 'task_funding' && !item.recipient_user_id
                    ? t('Pending verification')
                    : `#${item.recipient_user_id || item.user_id}`,
              },
              {
                id: 'status',
                header: t('Status'),
                cell: (item) =>
                  item.status === 'review'
                    ? t('Pending review')
                    : t(
                        (item.recipient_user_id || item.user_id) === userId
                          ? 'Credited to wallet'
                          : 'Reconciled'
                      ),
              },
              {
                id: 'time',
                header: t('Time'),
                cell: (item) => formatTimestampToDate(item.created_at),
              },
            ]}
          />
        </>
      )}
    </TitledCard>
  )
}
