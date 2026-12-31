import { createFileRoute, redirect } from '@tanstack/react-router'

import { ImageCanvas } from '@/features/image-canvas'
import { isSidebarModuleEnabled } from '@/lib/nav-modules'
import { requireAuthenticatedRoute } from '@/lib/require-authenticated-route'

export const Route = createFileRoute('/canvas/workflow')({
  beforeLoad: async ({ location }) => {
    await requireAuthenticatedRoute(location.href)
    if (!isSidebarModuleEnabled('creation', 'canvas')) {
      throw redirect({ to: '/dashboard' })
    }
  },
  component: () => <ImageCanvas workflow />,
})
