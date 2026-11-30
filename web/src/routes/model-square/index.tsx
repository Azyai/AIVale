import { createFileRoute, redirect } from '@tanstack/react-router'

import { validateModelCatalogSearch } from '@/features/model-square/catalog-state'

export const Route = createFileRoute('/model-square/')({
  validateSearch: validateModelCatalogSearch,
  beforeLoad: ({ location, search }) => {
    throw redirect({
      to: '/products/$productId',
      params: { productId: 'model-library' },
      search,
      hash: location.hash || undefined,
      replace: true,
    })
  },
})
