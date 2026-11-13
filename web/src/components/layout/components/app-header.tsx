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
import { PRODUCTS, type ProductId } from '@/features/platform-catalog'

import { ProductSiteHeader } from './product-site-header'

type AppHeaderProps = {
  productId?: ProductId
  showTopNav?: boolean
  leftContent?: React.ReactNode
  rightContent?: React.ReactNode
  showNotifications?: boolean
  showProfileDropdown?: boolean
}

export function AppHeader({
  productId = 'aitoken',
  showTopNav = true,
  leftContent,
  rightContent,
  showNotifications = true,
  showProfileDropdown = true,
}: AppHeaderProps) {
  const product = PRODUCTS.find((item) => item.id === productId)
  if (!product) throw new Error('Missing application product definition')

  return (
    <ProductSiteHeader
      product={product}
      variant='console'
      showNavigation={showTopNav}
      navContent={leftContent}
      rightContent={rightContent}
      showNotifications={showNotifications}
      showAuthButtons={showProfileDropdown}
    />
  )
}
