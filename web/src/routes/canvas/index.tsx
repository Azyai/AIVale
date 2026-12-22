import { createFileRoute, redirect } from '@tanstack/react-router'
import { z } from 'zod'

import { ImageCanvas } from '@/features/image-canvas'
import { isSidebarModuleEnabled } from '@/lib/nav-modules'
import { requireAuthenticatedRoute } from '@/lib/require-authenticated-route'

export const Route = createFileRoute('/canvas/')({
  validateSearch: z.object({
    workflow: z.boolean().optional().catch(undefined),
  }),
  beforeLoad: async ({ location }) => {
    await requireAuthenticatedRoute(location.href)
    if (!isSidebarModuleEnabled('chat', 'playground')) {
      throw redirect({ to: '/dashboard' })
    }
  },
  component: ImageCanvas,
})
