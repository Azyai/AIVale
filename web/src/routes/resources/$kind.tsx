import { createFileRoute, notFound } from '@tanstack/react-router'

import type { ResourceKind } from '@/features/agent-platform/library/catalog'
import { ResourceLibrary } from '@/features/agent-platform/library/page'

export const Route = createFileRoute('/resources/$kind')({
  loader: ({ params }) => {
    if (!['skill', 'tool', 'mcp'].includes(params.kind)) throw notFound()
    return params.kind as ResourceKind
  },
  component: ResourcePage,
})

function ResourcePage() {
  const kind = Route.useLoaderData()
  return <ResourceLibrary key={kind} kind={kind} publicView />
}
