import { createFileRoute } from '@tanstack/react-router'

import { ResourceHallOverview } from '@/features/agent-platform/library/overview'
import { requireVisibleSitePage } from '@/lib/site-page-guard'

export const Route = createFileRoute('/resources/')({
  beforeLoad: async ({ context }) => {
    await requireVisibleSitePage(context.queryClient, 'agent-scheduling')
  },
  component: ResourceHallOverview,
})
