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
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { StaticDataTable } from '@/components/data-table'
import { Button } from '@/components/ui/button'
import { TitledCard } from '@/components/ui/titled-card'
import type { QuotaTransferReceipt } from '@/features/users/types'
import { api } from '@/lib/api'
import { formatQuota, formatTimestampToDate } from '@/lib/format'
import { ROLE } from '@/lib/roles'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

interface TransferPage {
  items: QuotaTransferReceipt[]
  total: number
}

export function FundTransfersCard() {
  const { t } = useTranslation()
  const user = useAuthStore((state) => state.auth.user)
  const userId = user?.id
  const [scope, setScope] = useState<'self' | 'managed'>('self')
  const canViewManaged = user?.role === ROLE.SUPER_ADMIN
  const managedScope = canViewManaged && scope === 'managed'
  const [page, setPage] = useState(1)
  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ['fund-transfers', userId, managedScope, page],
    enabled: userId !== undefined,
    queryFn: async () => {
      const response = await api.get(
        managedScope
          ? '/api/user/quota-transfers'
          : '/api/user/self/quota-transfers',
        { params: { p: page, page_size: 10 } }
      )
      return requireServerSuccess(response.data).data as TransferPage
    },
  })
  return (
    <TitledCard
      title={t('Fund allocation history')}
      description={t(
        'Track fund allocations, reclaimed funds and platform balance adjustments.'
      )}
      disableHoverEffect
      contentClassName='space-y-4'
    >
      {canViewManaged && (
        <div className='flex flex-wrap gap-2' aria-label={t('Account scope')}>
          {(['self', 'managed'] as const).map((value) => (
            <Button
              key={value}
              size='sm'
              variant={scope === value ? 'default' : 'outline'}
              aria-pressed={scope === value}
              onClick={() => {
                setScope(value)
                setPage(1)
              }}
            >
              {t(value === 'self' ? 'My account' : 'All accounts')}
            </Button>
          ))}
        </div>
      )}
      {isError ? (
        <div role='alert' className='space-y-2'>
          <p>{t('Unable to load fund allocation history.')}</p>
          <Button variant='outline' onClick={() => void refetch()}>
            {t('Retry')}
          </Button>
        </div>
      ) : (
        <StaticDataTable
          data={data?.items ?? []}
          getRowKey={(item) => item.id}
          emptyContent={
            isLoading ? t('Loading...') : t('No fund allocations yet')
          }
          columns={[
            {
              id: 'type',
              header: t('Type'),
              cell: (item) => {
                if (!item.is_transfer) return t('Platform adjustment')
                if (item.mode === 'subtract') {
                  return t(
                    managedScope || item.operator_user_id === userId
                      ? 'Funds reclaimed'
                      : 'Funds reclaimed by administrator'
                  )
                }
                if (managedScope) return t('Fund transfer')
                return t(
                  item.operator_user_id === userId
                    ? 'Funds sent'
                    : 'Funds received'
                )
              },
            },
            {
              id: 'accounts',
              header: t('Accounts'),
              cell: (item) => {
                if (!item.is_transfer) {
                  return t('Operator #{{operator}} · Account #{{target}}', {
                    operator: item.operator_user_id,
                    target: item.target_user_id,
                  })
                }
                if (item.mode === 'subtract') {
                  return `#${item.target_user_id} → #${item.operator_user_id}`
                }
                return `#${item.operator_user_id} → #${item.target_user_id}`
              },
            },
            {
              id: 'amount',
              header: t(managedScope ? 'Target account change' : 'Amount'),
              cell: (item) => {
                let delta = item.target_after - item.target_before
                if (
                  item.is_transfer &&
                  !managedScope &&
                  item.operator_user_id === userId
                ) {
                  delta = -delta
                }
                let sign = ''
                if (delta > 0) sign = '+'
                if (delta < 0) sign = '-'
                const amount = `${sign}${formatQuota(Math.abs(delta))}`
                if (
                  !item.is_transfer &&
                  !managedScope &&
                  item.target_user_id !== userId
                ) {
                  return t('Account #{{id}}: {{amount}}', {
                    id: item.target_user_id,
                    amount,
                  })
                }
                return amount
              },
            },
            {
              id: 'balance',
              header: t('Balance change'),
              cell: (item) => {
                if (managedScope) {
                  return `${formatQuota(item.target_before)} → ${formatQuota(item.target_after)}`
                }
                if (item.is_transfer && item.operator_user_id === userId) {
                  if (
                    item.source_before === undefined ||
                    item.source_after === undefined
                  ) {
                    return '—'
                  }
                  return `${formatQuota(item.source_before)} → ${formatQuota(item.source_after)}`
                }
                return `${formatQuota(item.target_before)} → ${formatQuota(item.target_after)}`
              },
            },
            {
              id: 'time',
              header: t('Time'),
              cell: (item) => formatTimestampToDate(item.created_at),
            },
          ]}
        />
      )}
      <div
        className='flex flex-wrap items-center justify-end gap-2'
        aria-label={t('Fund allocation history pagination')}
      >
        <Button
          variant='outline'
          size='sm'
          disabled={page <= 1 || isFetching}
          onClick={() => setPage((value) => value - 1)}
        >
          {t('Previous')}
        </Button>
        <span className='text-muted-foreground text-sm'>
          {t('Page {{page}}', { page })}
        </span>
        <Button
          variant='outline'
          size='sm'
          disabled={isFetching || !data || page * 10 >= data.total}
          onClick={() => setPage((value) => value + 1)}
        >
          {t('Next')}
        </Button>
      </div>
    </TitledCard>
  )
}
