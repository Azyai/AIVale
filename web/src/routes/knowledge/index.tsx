import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { workspaceIdSchema } from '@/features/agent-platform/lib/workspace-read-transport'
import { KnowledgePage } from '@/features/knowledge/page'
import { requireAuthenticatedRoute } from '@/lib/require-authenticated-route'
import { requireVisibleSitePage } from '@/lib/site-page-guard'

const searchSchema = z.object({
  workspace_id: workspaceIdSchema.optional().catch(undefined),
  knowledge_id: workspaceIdSchema.optional().catch(undefined),
})
export const Route = createFileRoute('/knowledge/')({
  beforeLoad: async ({ context, location }) => {
    await requireAuthenticatedRoute(location.href)
    await requireVisibleSitePage(context.queryClient, 'knowledge')
  },
  validateSearch: searchSchema,
  component: KnowledgeRoute,
})
function KnowledgeRoute() {
  const search = Route.useSearch()
  return (
    <KnowledgePage
      workspaceId={search.workspace_id}
      knowledgeId={search.knowledge_id}
    />
  )
}
