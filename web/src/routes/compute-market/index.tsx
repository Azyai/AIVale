import { createFileRoute } from '@tanstack/react-router'

import { ComputeMarket } from '@/features/products/compute-market'

export const Route = createFileRoute('/compute-market/')({
  component: ComputeMarket,
})
