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
import { linkOptions } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import type { ShowcaseModule } from './showcase-services'

export function useModuleCopy(module: ShowcaseModule) {
  const { t } = useTranslation()

  switch (module) {
    case 'algorithm':
      return {
        description: t(
          'Start with a business scenario and find the vertical models, proven workflows, data and expertise needed to build a solution.'
        ),
        scope: [
          {
            title: t('Models and algorithms'),
            description: t(
              'Compare model capabilities and adapt algorithms to the task.'
            ),
          },
          {
            title: t('Workflows and datasets'),
            description: t(
              'Reuse proven workflows, example solutions and curated datasets.'
            ),
          },
          {
            title: t('Experts and engineers'),
            description: t(
              'Find specialist expertise for solution design and integration.'
            ),
          },
        ],
        catalogTitle: t('Scenario resources'),
        related: [
          {
            link: linkOptions({ to: '/resources' }),
            label: t('Resource Hall'),
          },
          {
            link: linkOptions({ to: '/agent-demo' }),
            label: t('Agent workbench demo'),
          },
        ],
      }
    case 'compute':
      return {
        description: t(
          'Match training and inference workloads to compute from cities and companies, with optimization expertise for education, research and industry.'
        ),
        scope: [
          {
            title: t('Regional and enterprise compute'),
            description: t(
              'Compare computing capacity by location, accelerator and workload.'
            ),
          },
          {
            title: t('Workload matching'),
            description: t(
              'Match requirements from schools, universities, research institutes and industry.'
            ),
          },
          {
            title: t('Optimization specialists'),
            description: t(
              'Find engineers who can guide deployment and improve utilization.'
            ),
          },
        ],
        catalogTitle: t('Compute resources and requests'),
        related: [
          {
            link: linkOptions({ to: '/compute-market' }),
            label: t('Compute market'),
          },
          {
            link: linkOptions({ to: '/compute-center' }),
            label: t('Compute Center'),
          },
        ],
      }
    case 'token':
      return {
        description: t(
          'Access model services from different providers through one gateway and one key. Switch models or providers without rewriting the integration.'
        ),
        scope: [
          {
            title: t('Compatible protocols'),
            description: t(
              'Connect with OpenAI, Anthropic and Gemini-compatible protocols.'
            ),
          },
          {
            title: t('Unified model endpoints'),
            description: t(
              'Use chat, reasoning, multimodal inputs, embeddings, reranking, speech and image endpoints.'
            ),
          },
          {
            title: t('Model and provider selection'),
            description: t(
              'The platform catalog covers 100+ models from 50+ sources. Choose models and providers to fit your workload.'
            ),
          },
        ],
        catalogTitle: t('Model routing examples'),
        related: [
          {
            link: linkOptions({
              to: '/products/$productId',
              params: { productId: 'aitoken' },
              hash: 'api-access',
            }),
            label: t('API access guide'),
          },
          {
            link: linkOptions({ to: '/pricing' }),
            label: t('API model catalog'),
          },
        ],
      }
  }
}
