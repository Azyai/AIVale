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
import { createFileRoute } from '@tanstack/react-router'

import { LoadingState } from '@/components/loading-state'
import { Home } from '@/features/home'
import { ShowcaseHome } from '@/features/jingxi-showcase/showcase-home'
import { useStatus } from '@/hooks/use-status'

export const Route = createFileRoute('/')({
  component: HomeRoute,
})

function HomeRoute() {
  const { status, loading } = useStatus()

  if (loading) return <LoadingState className='min-h-svh' />
  return status?.jingxi_demo === true ? <ShowcaseHome /> : <Home />
}
