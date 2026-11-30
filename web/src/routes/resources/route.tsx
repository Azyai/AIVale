import { createFileRoute, Outlet } from '@tanstack/react-router'

import { PRODUCTS } from '@/features/platform-catalog'
import { ProductPortal } from '@/features/products/product-portal'

export const Route = createFileRoute('/resources')({
  component: ResourceLayout,
})

function ResourceLayout() {
  const product = PRODUCTS.find((item) => item.id === 'agent-scheduling')
  if (!product) return null
  return (
    <ProductPortal product={product} fullBleed>
      <div className='pt-[var(--app-header-height)]'>
        <Outlet />
      </div>
    </ProductPortal>
  )
}
