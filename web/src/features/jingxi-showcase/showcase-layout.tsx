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
import { Network } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Footer } from '@/components/layout/components/footer'
import { PublicLayout } from '@/components/layout/components/public-layout'

import {
  showcaseModules,
  showcaseServices,
  type ShowcaseModule,
} from './showcase-services'

import '@/styles/jingxi-showcase.css'

export function ShowcaseLayout(props: {
  active?: ShowcaseModule
  children: ReactNode
}) {
  const { t } = useTranslation()

  return (
    <PublicLayout
      showMainContainer={false}
      header={
        <header className='showcase-header'>
          <div className='showcase-container showcase-header-inner'>
            <Link to='/' className='showcase-brand'>
              <span className='showcase-brand-mark'>
                <Network size={22} aria-hidden='true' />
              </span>
              <span>{t('Jingxi Think Tank')}</span>
            </Link>
            <nav className='showcase-nav' aria-label={t('Core services')}>
              {showcaseModules.map((module) => {
                const service = showcaseServices[module]
                return (
                  <Link
                    key={module}
                    to={service.href}
                    aria-current={module === props.active ? 'page' : undefined}
                  >
                    {t(service.title)}
                  </Link>
                )
              })}
            </nav>
            <span className='showcase-header-demo'>
              {t('Project showcase')}
            </span>
          </div>
        </header>
      }
    >
      <main id='main-content' className='showcase-main'>
        {props.children}
      </main>
      <Footer name={t('Jingxi Think Tank')} columns={[]} />
    </PublicLayout>
  )
}
