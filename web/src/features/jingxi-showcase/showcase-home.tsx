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
import { ArrowDown, ArrowRight, Network } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button, buttonVariants } from '@/components/ui/button'

import { ShowcaseLayout } from './showcase-layout'
import { showcaseModules, showcaseServices } from './showcase-services'

function GatewayMap() {
  const { t } = useTranslation()

  return (
    <figure
      className='showcase-gateway-map'
      aria-label={t('Three scheduling services connected by a unified gateway')}
    >
      <div className='showcase-gateway-hub'>
        <Network size={25} aria-hidden='true' />
        <span>{t('Unified gateway')}</span>
      </div>
      <div className='showcase-gateway-branches' aria-hidden='true' />
      <ul className='showcase-gateway-services' role='list'>
        {showcaseModules.map((module) => {
          const service = showcaseServices[module]
          return (
            <li key={module} data-service={module}>
              <service.icon size={18} aria-hidden='true' />
              <span>{t(service.title)}</span>
            </li>
          )
        })}
      </ul>
    </figure>
  )
}

export function ShowcaseHome() {
  const { t } = useTranslation()
  const serviceCopy = {
    algorithm: {
      description: t(
        'Find specialized models, datasets, algorithms and proven workflows for a scenario, with access to experts and AI engineers across China.'
      ),
      topics: [
        t('Models and datasets'),
        t('Algorithms and workflows'),
        t('Expert resources'),
      ],
    },
    compute: {
      description: t(
        'Match regional and enterprise compute with schools, universities, research institutes and businesses. Connect with engineers for workload optimization.'
      ),
      topics: [
        t('Compute supply'),
        t('Demand matching'),
        t('Optimization experts'),
      ],
    },
    token: {
      description: t(
        'Connect to models across providers through one gateway. Use one API key for chat, reasoning, multimodal, embedding, reranking, audio and image APIs.'
      ),
      topics: ['OpenAI', 'Anthropic', 'Gemini'],
    },
  }

  return (
    <ShowcaseLayout>
      <section className='showcase-hero' aria-labelledby='jingxi-title'>
        <div className='showcase-container showcase-hero-inner'>
          <div>
            <h1 id='jingxi-title'>
              {t('AI Capability Orchestration and Services Platform')}
            </h1>
            <p className='showcase-hero-description'>
              {t(
                'A unified gateway connects algorithm solutions, compute supply and demand, and model APIs. Choose the scheduling service that fits your needs.'
              )}
            </p>
            <p className='showcase-support'>
              <span>{t('Technical Support')}</span>
              <strong>京西智谷</strong>
              <strong>赛迪数科</strong>
            </p>
            <Button
              render={<a href='#jingxi-services' />}
              className='showcase-hero-action'
              size='lg'
            >
              {t('Explore the services')}
              <ArrowDown aria-hidden='true' />
            </Button>
          </div>
          <GatewayMap />
        </div>
      </section>

      <section
        id='jingxi-services'
        className='showcase-container showcase-services'
        aria-labelledby='jingxi-services-title'
        tabIndex={-1}
      >
        <h2 id='jingxi-services-title'>{t('Core services')}</h2>
        <div className='showcase-service-grid'>
          {showcaseModules.map((module) => {
            const service = showcaseServices[module]
            const copy = serviceCopy[module]
            return (
              <article
                key={module}
                className='showcase-service-card'
                data-service={module}
              >
                <div className='showcase-service-icon'>
                  <service.icon size={23} aria-hidden='true' />
                </div>
                <h3>{t(service.title)}</h3>
                <p className='showcase-service-subtitle'>
                  {t(service.subtitle)}
                </p>
                <p className='showcase-service-description'>
                  {copy.description}
                </p>
                <ul className='showcase-service-topics' role='list'>
                  {copy.topics.map((topic) => (
                    <li key={topic}>{topic}</li>
                  ))}
                </ul>
                <Link
                  to={service.href}
                  className={buttonVariants({
                    variant: 'ghost',
                    className: 'showcase-service-link',
                  })}
                >
                  {t('Open {{service}}', { service: t(service.title) })}
                  <ArrowRight aria-hidden='true' />
                </Link>
              </article>
            )
          })}
        </div>
      </section>

      <section
        className='showcase-container showcase-gateway-summary'
        aria-labelledby='jingxi-access-title'
      >
        <div>
          <h2 id='jingxi-access-title'>
            {t('One integration, multiple model providers')}
          </h2>
          <p>
            {t(
              'Switch models or upstream providers without changing the integration code. The figures describe platform capabilities. Service catalogs display sample records.'
            )}
          </p>
        </div>
        <dl>
          <div>
            <dt>{t('API key')}</dt>
            <dd>1</dd>
          </div>
          <div>
            <dt>{t('Listed models')}</dt>
            <dd>100+</dd>
          </div>
          <div>
            <dt>{t('Model sources')}</dt>
            <dd>50+</dd>
          </div>
        </dl>
      </section>
    </ShowcaseLayout>
  )
}
