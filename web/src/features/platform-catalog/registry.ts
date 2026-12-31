/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
export const PRODUCT_GROUPS = [
  { id: 'models', titleKey: 'Model services' },
  { id: 'agents', titleKey: 'Agent platform' },
  { id: 'data', titleKey: 'Data and knowledge' },
  { id: 'creation', titleKey: 'Creative studio' },
] as const

export type ProductGroupId = (typeof PRODUCT_GROUPS)[number]['id']
export type ProductId =
  | 'aitoken'
  | 'compute'
  | 'model-library'
  | 'workbench'
  | 'agent-scheduling'
  | 'datasets'
  | 'knowledge'
  | 'infinite-canvas'

export type ReleaseStage = 'available' | 'limited' | 'planned' | 'offline'

export const RELEASE_STAGE_LABEL_KEYS: Record<ReleaseStage, string> = {
  available: 'Open for use',
  limited: 'Limited availability',
  planned: 'Planned',
  offline: 'Offline rental available',
}

export type ProductDefinition = {
  readonly id: ProductId
  readonly group: ProductGroupId
  readonly titleKey: string
  readonly descriptionKey: string
  readonly overviewHref: `/products/${ProductId}`
  readonly releaseStage: ReleaseStage
  readonly aliases: readonly string[]
}

export const PRODUCTS: readonly ProductDefinition[] = [
  {
    id: 'aitoken',
    group: 'models',
    titleKey: 'AIToken',
    descriptionKey: 'Connect to model APIs and manage keys, usage, and costs.',
    overviewHref: '/products/aitoken',
    releaseStage: 'available',
    aliases: ['Token', 'API gateway', '模型网关', '模型閘道'],
  },
  {
    id: 'model-library',
    group: 'models',
    titleKey: 'Model library',
    descriptionKey:
      'Browse models by task, compare their specifications, and review usage guidance.',
    overviewHref: '/products/model-library',
    releaseStage: 'available',
    aliases: [
      'Model assets',
      'Model Square',
      '模型库',
      '模型庫',
      '模型广场',
      '模型廣場',
      '模型资产',
      '模型資產',
      '可部署模型',
    ],
  },
  {
    id: 'workbench',
    group: 'agents',
    titleKey: 'Agent workbench',
    descriptionKey: 'Manage workspaces, members, and agent access.',
    overviewHref: '/products/workbench',
    releaseStage: 'available',
    aliases: ['Workspace', '智能体工作台', '智慧體工作台', '工作区', '工作區'],
  },
  {
    id: 'agent-scheduling',
    group: 'agents',
    titleKey: 'Resource library',
    descriptionKey:
      'Give your Agents reusable expertise, precise tools and connected services.',
    overviewHref: '/products/agent-scheduling',
    releaseStage: 'available',
    aliases: [
      'Agent execution',
      'Agent 智能调度',
      'Agent 智能調度',
      '任务调度',
      '任務調度',
    ],
  },
  {
    id: 'datasets',
    group: 'data',
    titleKey: 'Datasets',
    descriptionKey:
      'Manage text datasets, import files, and keep every version in your workspace.',
    overviewHref: '/products/datasets',
    releaseStage: 'limited',
    aliases: ['Dataset Center', '数据集', '資料集'],
  },
  {
    id: 'knowledge',
    group: 'data',
    titleKey: 'RAG system',
    descriptionKey:
      'Import documents, choose splitting strategies and retrieve source passages for Agents.',
    overviewHref: '/products/knowledge',
    releaseStage: 'available',
    aliases: [
      'RAG',
      'Knowledge',
      '知识库',
      '知識庫',
      '文档拆分',
      'Document splitting',
    ],
  },
  {
    id: 'infinite-canvas',
    group: 'creation',
    titleKey: 'Infinite canvas',
    descriptionKey:
      'Generate images, videos and copy, connect creative nodes, and keep every result in one workspace.',
    overviewHref: '/products/infinite-canvas',
    releaseStage: 'available',
    aliases: [
      'Canvas',
      'Creative studio',
      'AI creation',
      '无限画布',
      '画布',
      '即梦画布',
    ],
  },
  {
    id: 'compute',
    group: 'models',
    titleKey: 'Compute scheduling platform',
    descriptionKey:
      'Explore GPU rental products for AI training, inference, and development.',
    overviewHref: '/products/compute',
    releaseStage: 'offline',
    aliases: ['GPU rental', 'GPU compute', '算力租赁', '显卡租赁', '算力调度'],
  },
]

// Public demo scope is independent of historical routes and runtime access.
export const PUBLIC_PRODUCT_IDS: readonly ProductId[] = [
  'aitoken',
  'model-library',
  'workbench',
  'agent-scheduling',
  'knowledge',
  'infinite-canvas',
  'compute',
]

export const PUBLIC_PRODUCTS = PRODUCTS.filter((product) =>
  PUBLIC_PRODUCT_IDS.includes(product.id)
)

export const SHOW_BUSINESS_HALL_IN_DEMO = false

export const BUSINESS_AREAS = [
  {
    id: 'tasks',
    titleKey: 'Task center',
    descriptionKey:
      'Define requests, follow delivery, and accept completed work.',
    releaseStage: 'planned',
  },
  {
    id: 'runs',
    titleKey: 'Run history',
    descriptionKey: 'Inspect real Agent and workflow executions.',
    releaseStage: 'planned',
  },
  {
    id: 'dispatch',
    titleKey: 'Dispatch console',
    descriptionKey: 'Choose a published Agent or workflow to run.',
    releaseStage: 'planned',
  },
  {
    id: 'approvals',
    titleKey: 'Approval center',
    descriptionKey: 'Review workflow content waiting for your decision.',
    releaseStage: 'planned',
  },
  {
    id: 'bounties',
    titleKey: 'Team request board',
    descriptionKey: 'Publish and take on requests within a workspace.',
    releaseStage: 'planned',
  },
] as const
