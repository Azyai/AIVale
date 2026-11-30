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
import { createFileRoute, notFound, redirect } from '@tanstack/react-router'

import { validateModelCatalogSearch } from '@/features/model-square/catalog-state'
import { PRODUCTS } from '@/features/platform-catalog'
import { ProductDetailPage } from '@/features/products'
import { requireVisibleSitePage } from '@/lib/site-page-guard'

function findProduct(productId: string) {
  const product = PRODUCTS.find((item) => item.id === productId)
  if (!product) throw notFound()
  return product
}

const legacyGuideHashes = new Set([
  'model-selection-guide',
  'deployment-services',
])
const legacyCatalogHashes = new Set([
  'model-catalog',
  'model-workbench',
  'model-repositories',
])

export const Route = createFileRoute('/products/$productId')({
  validateSearch: validateModelCatalogSearch,
  beforeLoad: async ({ context, params, location, search }) => {
    const product = findProduct(params.productId)
    await requireVisibleSitePage(context.queryClient, product.id)
    if (product.id !== 'model-library') return
    if (legacyGuideHashes.has(location.hash)) {
      throw redirect({ to: '/products/model-library/guide', replace: true })
    }
    if (legacyCatalogHashes.has(location.hash) || search.domain) {
      throw redirect({
        to: '/products/model-library/catalog',
        search,
        replace: true,
      })
    }
  },
  loader: ({ params }) => findProduct(params.productId),
  component: ProductDetailRoute,
})

function ProductDetailRoute() {
  return <ProductDetailPage product={Route.useLoaderData()} />
}
