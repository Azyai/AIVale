import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { ImageCanvas } from '@/features/image-canvas'
import { InfiniteCanvasLayout } from '@/features/image-canvas/infinite-canvas-layout'
import { requireAuthenticatedRoute } from '@/lib/require-authenticated-route'
import { requireVisibleSitePage } from '@/lib/site-page-guard'

export const Route = createFileRoute('/canvas/')({
  validateSearch: z.object({
    workflow: z.boolean().optional().catch(undefined),
  }),
  beforeLoad: async ({ context, location }) => {
    await requireAuthenticatedRoute(location.href)
    await requireVisibleSitePage(context.queryClient, 'infinite-canvas')
  },
  component: () => (
    <InfiniteCanvasLayout>
      <ImageCanvas />
    </InfiniteCanvasLayout>
  ),
})
