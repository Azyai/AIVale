import { createFileRoute } from '@tanstack/react-router'

import { ComputeMarket } from '@/features/products/compute-market'
import { requireVisibleSitePage } from '@/lib/site-page-guard'

export const Route = createFileRoute('/compute-market/')({
  beforeLoad: async ({ context }) => {
    await requireVisibleSitePage(context.queryClient, 'compute')
  },
  component: ComputeMarket,
})
