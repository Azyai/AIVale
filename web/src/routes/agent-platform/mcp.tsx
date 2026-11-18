import { createFileRoute } from '@tanstack/react-router'

import { MCPPage } from '@/features/agent-platform/mcp/page'

export const Route = createFileRoute('/agent-platform/mcp')({
  component: MCPPage,
})
