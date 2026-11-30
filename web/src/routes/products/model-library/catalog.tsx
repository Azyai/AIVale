import { createFileRoute, notFound } from '@tanstack/react-router'

import { ModelLibraryCatalog } from '@/features/model-square'
import { validateModelCatalogSearch } from '@/features/model-square/catalog-state'
import { PRODUCTS } from '@/features/platform-catalog'
import { ProductPortal } from '@/features/products/product-portal'
import { requireVisibleSitePage } from '@/lib/site-page-guard'

export const Route = createFileRoute('/products/model-library/catalog')({
  validateSearch: validateModelCatalogSearch,
  beforeLoad: ({ context }) =>
    requireVisibleSitePage(context.queryClient, 'model-library'),
  component: ModelLibraryCatalogRoute,
})

function ModelLibraryCatalogRoute() {
  const product = PRODUCTS.find((item) => item.id === 'model-library')
  if (!product) throw notFound()

  return (
    <ProductPortal product={product} fullBleed noWash>
      <ModelLibraryCatalog />
    </ProductPortal>
  )
}
