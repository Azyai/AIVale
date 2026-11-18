import { createFileRoute } from '@tanstack/react-router'

import { MCPPage } from '@/features/agent-platform/mcp/page'

export const Route = createFileRoute('/agent-platform/w/$workspace_id_/mcp')({
  component: MCPRoute,
})

function MCPRoute() {
  return <MCPPage workspaceId={Route.useParams().workspace_id} />
}
