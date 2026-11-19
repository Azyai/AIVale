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
import { createFileRoute, notFound } from '@tanstack/react-router'

import { PRODUCTS } from '@/features/platform-catalog'
import { ProductDetailPage } from '@/features/products'
import { requireVisibleSitePage } from '@/lib/site-page-guard'

function findProduct(productId: string) {
  const product = PRODUCTS.find((item) => item.id === productId)
  if (!product) throw notFound()
  return product
}

export const Route = createFileRoute('/products/$productId')({
  beforeLoad: async ({ context, params }) => {
    const product = findProduct(params.productId)
    await requireVisibleSitePage(context.queryClient, product.id)
  },
  loader: ({ params }) => findProduct(params.productId),
  component: ProductDetailRoute,
})

function ProductDetailRoute() {
  return <ProductDetailPage product={Route.useLoaderData()} />
}
