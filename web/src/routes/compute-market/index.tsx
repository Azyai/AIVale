import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { ComputeMarket } from '@/features/products/compute-market'
import { requireVisibleSitePage } from '@/lib/site-page-guard'

export const Route = createFileRoute('/compute-market/')({
  validateSearch: z.object({
    accelerator: z
      .string()
      .max(64)
      .regex(/^[a-z0-9-]+$/)
      .optional()
      .catch(undefined),
  }),
  beforeLoad: async ({ context }) => {
    await requireVisibleSitePage(context.queryClient, 'compute')
  },
  component: ComputeMarket,
})
