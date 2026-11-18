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
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

import { WalletBillingNote } from './wallet-billing-note'

export function PersonalSettingsPage() {
  const { t } = useTranslation()
  return (
    <section className='mx-auto w-full max-w-3xl'>
      <header className='studio-page-heading'>
        <div>
          <h2>{t('Personal settings')}</h2>
          <p>
            {t(
              'Agents, workflows and knowledge chat share your personal wallet.'
            )}
          </p>
        </div>
      </header>
      <div className='space-y-4 border-y py-6'>
        <h3 className='text-lg font-semibold'>{t('Pay as you go')}</h3>
        <p className='text-muted-foreground max-w-prose text-sm leading-6'>
          {t(
            'Choose a model and start. Actual model usage is deducted from your personal wallet.'
          )}
        </p>
        <WalletBillingNote />
      </div>
      <div className='mt-6'>
        <Button
          variant='outline'
          render={<Link to='/agent-platform/personal' />}
        >
          {t('Personal workspace settings')}
        </Button>
      </div>
    </section>
  )
}
