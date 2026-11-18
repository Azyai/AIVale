import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { ResourceLibrary } from '@/features/agent-platform/library/page'

export const Route = createFileRoute('/agent-platform/library')({
  validateSearch: z.object({
    kind: z.enum(['skill', 'tool', 'mcp']).optional(),
    scope: z.enum(['public', 'mine']).optional(),
  }),
  component: LibraryPage,
})

function LibraryPage() {
  const search = Route.useSearch()
  return <ResourceLibrary kind={search.kind} initialScope={search.scope} />
}
