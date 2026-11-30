import { createFileRoute, notFound } from '@tanstack/react-router'

import { ModelSelectionGuide } from '@/features/model-square/selection-guide'
import { PRODUCTS } from '@/features/platform-catalog'
import { ProductPortal } from '@/features/products/product-portal'
import { requireVisibleSitePage } from '@/lib/site-page-guard'

export const Route = createFileRoute('/products/model-library/guide')({
  beforeLoad: ({ context }) =>
    requireVisibleSitePage(context.queryClient, 'model-library'),
  component: ModelLibraryGuideRoute,
})

function ModelLibraryGuideRoute() {
  const product = PRODUCTS.find((item) => item.id === 'model-library')
  if (!product) throw notFound()

  return (
    <ProductPortal product={product} fullBleed noWash>
      <ModelSelectionGuide />
    </ProductPortal>
  )
}
