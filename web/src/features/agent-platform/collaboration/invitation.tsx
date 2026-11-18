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
import { Link } from '@tanstack/react-router'
import { ArrowUpRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { TeamAvatar } from './team-avatar'

export function CollaborationInvitation(props: { workspaceId: string }) {
  const { t } = useTranslation()
  return (
    <Link
      to='/agent-platform/w/$workspace_id/collaboration'
      params={{ workspace_id: props.workspaceId }}
      className='studio-invitation'
    >
      <div>
        <h3>{t('Workflows')}</h3>
        <p>
          {t(
            'Reuse published Agents, connect their results, and add routing where the work needs a decision.'
          )}
        </p>
        <span>
          {t('Canvas')}
          <ArrowUpRight aria-hidden='true' />
        </span>
      </div>
      <div className='studio-invitation-team' aria-hidden='true'>
        <TeamAvatar tone='sage' />
        <TeamAvatar tone='ink' />
        <TeamAvatar tone='clay' />
      </div>
    </Link>
  )
}
