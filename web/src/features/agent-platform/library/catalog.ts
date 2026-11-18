import catalog from '../../../../../pkg/agentresources/catalog.json'

export type ResourceKind = 'skill' | 'tool' | 'mcp'
export type StudioResource = {
  id: string
  kind: ResourceKind
  name: string
  description: string
  version: string
  publisher: string
  source: string
  license: string
  content: string
  instruction?: string
  origin?: 'official' | 'community'
  visibility?: 'public' | 'private'
  owner_id?: string
  is_owner?: boolean
  revision?: number
  created_at?: number
  updated_at?: number
}
const mcpDisplayNames: Record<string, string> = {
  'mcp-com.cloudflare.mcp-mcp': 'Cloudflare MCP',
  'mcp-com.stripe-mcp': 'Stripe MCP',
  'mcp-com.gitlab-mcp': 'GitLab MCP',
  'mcp-com.airtable-mcp': 'Airtable MCP',
}

export const resources = (catalog as StudioResource[]).map((resource) => ({
  ...resource,
  origin: 'official' as const,
  visibility: 'public' as const,
  is_owner: false,
  name: mcpDisplayNames[resource.id] ?? resource.name,
}))
export const resourceLabels = {
  skill: 'Skills',
  tool: 'Tools',
  mcp: 'MCP',
} as const
