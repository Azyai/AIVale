import { createFileRoute } from '@tanstack/react-router'

import { ResourceHallOverview } from '@/features/agent-platform/library/overview'

export const Route = createFileRoute('/resources/')({
  component: ResourceHallOverview,
})
