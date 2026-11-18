import { useCallback } from 'react'

import { useResourcePage } from './queries'

export type ResourceOverviewMetrics = {
  skill: number
  tool: number
  mcp: number
  official: number
  community: number
  total: number
}

export function useResourceOverviewMetrics(): {
  data: ResourceOverviewMetrics | undefined
  isPending: boolean
  isError: boolean
  isFetching: boolean
  refetch: () => Promise<void>
} {
  const skill = useResourcePage({
    scope: 'public',
    kind: 'skill',
    limit: 1,
    offset: 0,
  })
  const tool = useResourcePage({
    scope: 'public',
    kind: 'tool',
    limit: 1,
    offset: 0,
  })
  const mcp = useResourcePage({
    scope: 'public',
    kind: 'mcp',
    limit: 1,
    offset: 0,
  })
  const official = useResourcePage({
    scope: 'public',
    origin: 'official',
    limit: 1,
    offset: 0,
  })
  const community = useResourcePage({
    scope: 'public',
    origin: 'community',
    limit: 1,
    offset: 0,
  })
  const pages = [skill, tool, mcp, official, community]
  const ready = pages.every(
    (page) => page.isSuccess && page.isFetchedAfterMount
  )
  const isError = pages.some((page) => page.isError)
  let data: ResourceOverviewMetrics | undefined
  if (
    ready &&
    skill.data &&
    tool.data &&
    mcp.data &&
    official.data &&
    community.data
  ) {
    data = {
      skill: skill.data.total,
      tool: tool.data.total,
      mcp: mcp.data.total,
      official: official.data.total,
      community: community.data.total,
      total: skill.data.total + tool.data.total + mcp.data.total,
    }
  }
  const refetchSkill = skill.refetch
  const refetchTool = tool.refetch
  const refetchMcp = mcp.refetch
  const refetchOfficial = official.refetch
  const refetchCommunity = community.refetch
  const refetch = useCallback(async () => {
    await Promise.all([
      refetchSkill(),
      refetchTool(),
      refetchMcp(),
      refetchOfficial(),
      refetchCommunity(),
    ])
  }, [refetchSkill, refetchTool, refetchMcp, refetchOfficial, refetchCommunity])
  return {
    data,
    isPending: !isError && !ready,
    isError,
    isFetching: pages.some((page) => page.isFetching),
    refetch,
  }
}
