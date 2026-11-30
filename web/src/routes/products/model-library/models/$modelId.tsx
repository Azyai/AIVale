import { createFileRoute, notFound } from '@tanstack/react-router'

import { ModelLibraryDetail } from '@/features/model-square'
import { MODELS } from '@/features/model-square/catalog'
import { validateModelCatalogSearch } from '@/features/model-square/catalog-state'
import { PRODUCTS } from '@/features/platform-catalog'
import { ProductPortal } from '@/features/products/product-portal'
import { requireVisibleSitePage } from '@/lib/site-page-guard'

export const Route = createFileRoute('/products/model-library/models/$modelId')(
  {
    validateSearch: validateModelCatalogSearch,
    beforeLoad: async ({ context }) => {
      await requireVisibleSitePage(context.queryClient, 'model-library')
    },
    loader: ({ params }) => {
      const model = MODELS.find((item) => item.id === params.modelId)
      const product = PRODUCTS.find((item) => item.id === 'model-library')
      if (!model || !product) throw notFound()
      return { model, product }
    },
    component: ModelLibraryDetailRoute,
  }
)

function ModelLibraryDetailRoute() {
  const { model, product } = Route.useLoaderData()
  return (
    <ProductPortal product={product} fullBleed noWash>
      <ModelLibraryDetail key={model.id} model={model} />
    </ProductPortal>
  )
}
