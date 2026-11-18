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
import { Users } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { StaticDataTable } from '@/components/data-table'
import { Input } from '@/components/ui/input'
import { TitledCard } from '@/components/ui/titled-card'
import { requireServerSuccess } from '@/lib/server-error-message'

import { adminListTeams } from './api'

export function AdminTeams() {
  const { t } = useTranslation()
  const [keyword, setKeyword] = useState('')
  const { data, isLoading } = useQuery({
    queryKey: ['resource-teams', keyword],
    queryFn: async () =>
      requireServerSuccess(
        await adminListTeams({ page: 1, page_size: 100, keyword })
      ),
  })
  return (
    <TitledCard
      title={t('Resource teams')}
      description={t(
        'Teams share resources. Account balances and allocations are managed in Organizations and users.'
      )}
      icon={<Users className='size-4' />}
      disableHoverEffect
      contentClassName='space-y-4'
    >
      <Input
        value={keyword}
        onChange={(event) => setKeyword(event.target.value)}
        aria-label={t('Search teams')}
        placeholder={t('Search teams')}
        className='max-w-sm'
      />
      <StaticDataTable
        data={data?.data ?? []}
        getRowKey={(team) => team.id}
        emptyContent={isLoading ? t('Loading...') : t('No teams found')}
        columns={[
          { id: 'name', header: t('Team'), cell: (team) => team.name },
          {
            id: 'owner',
            header: t('Owner ID'),
            cell: (team) => team.owner_user_id,
          },
          {
            id: 'members',
            header: t('Members'),
            cell: (team) => team.member_count,
          },
          {
            id: 'tokens',
            header: t('API Keys'),
            cell: (team) => team.token_count,
          },
        ]}
      />
    </TitledCard>
  )
}
