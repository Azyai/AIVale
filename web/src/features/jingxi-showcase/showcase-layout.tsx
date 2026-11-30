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
import { PublicHeader } from '@/components/layout/components/public-header'
import { PublicLayout } from '@/components/layout/components/public-layout'

import {
  showcaseModules,
  showcaseServices,
  type ShowcaseModule,
} from './showcase-services'

import '@/features/model-square/model-library-fonts.css'
import '@/styles/jingxi-showcase.css'

export function ShowcaseLayout(props: {
  active?: ShowcaseModule
  children: ReactNode
}) {
  const { t } = useTranslation()

  return (
    <div className='jingxi-shell'>
      <PublicLayout
        showMainContainer={false}
        header={
          <PublicHeader
            className='showcase-header'
            siteName={t('Jingxi Think Tank')}
            showAuthButtons={false}
            showNotifications={false}
            showThemeSwitch={false}
            logo={
              <span className='showcase-brand-mark'>
                <Network size={19} aria-hidden='true' />
              </span>
            }
            navContent={
              <nav className='showcase-nav' aria-label={t('Core services')}>
                {showcaseModules.map((module) => {
                  const service = showcaseServices[module]
                  return (
                    <Link
                      key={module}
                      to={service.href}
                      aria-current={
                        module === props.active ? 'page' : undefined
                      }
                    >
                      {t(service.title)}
                    </Link>
                  )
                })}
              </nav>
            }
          />
        }
      >
        <main id='main-content' className='showcase-main'>
          {props.children}
        </main>
        <Footer
          name={t('Jingxi Think Tank')}
          columns={[]}
          className='showcase-footer'
        />
      </PublicLayout>
    </div>
  )
}
