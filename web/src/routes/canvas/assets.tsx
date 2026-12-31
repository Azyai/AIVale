import { createFileRoute } from '@tanstack/react-router'

import { InfiniteCanvasLayout } from '@/features/image-canvas/infinite-canvas-layout'
import { CanvasResourcesPage } from '@/features/image-canvas/resources-page'
import { requireAuthenticatedRoute } from '@/lib/require-authenticated-route'
import { requireVisibleSitePage } from '@/lib/site-page-guard'

export const Route = createFileRoute('/canvas/assets')({
  beforeLoad: async ({ context, location }) => {
    await requireAuthenticatedRoute(location.href)
    await requireVisibleSitePage(context.queryClient, 'infinite-canvas')
  },
  component: () => (
    <InfiniteCanvasLayout>
      <CanvasResourcesPage />
    </InfiniteCanvasLayout>
  ),
})
