import type { TaskPluginListItem, TaskPluginMeta } from '../types'

const jjWanKey = 'vstecs-wan3'
export const jjWanName = 'jj Wan 3.0 Video'

export type DashboardPluginRow = TaskPluginListItem & {
  dashboard_driver?: string
}

// The alias is exclusively a label. A plugin actually keyed "jj" remains
// independent. Never use a display value for a request, binding or cache key.
export function isJjWan(key: string | undefined): boolean {
  return key === jjWanKey
}

export function pluginDisplayKey(key: string): string {
  return isJjWan(key) ? 'jj' : key
}

export function pluginDisplayName(meta: TaskPluginMeta): string {
  return isJjWan(meta.key) ? jjWanName : meta.name
}

export function mentionsJjWan(message: string): boolean {
  return (
    message.toLowerCase().includes(jjWanKey) ||
    /(?:伟仕(?:佳杰|生态)|vstecs)\s*wan\s*3/i.test(message)
  )
}

export function pluginVersionLabel(key: string, version: string): string {
  return isJjWan(key)
    ? version.replaceAll(/vstecs(?:-wan3)?|伟仕(?:佳杰|生态)?/gi, 'jj')
    : version
}

// Also protect the rendered list during a rolling upgrade, when an older
// server may ignore view=dashboard. Never use raw metadata as a fallback
// for the source, the icon, upstream addresses or the version history.
export function dashboardPlugin(item: DashboardPluginRow): TaskPluginListItem {
  // Restore the original identity at the API boundary. Do not resolve an
  // arbitrary key, model name or display label to a management target.
  const projected = item.dashboard_driver === 'jj-wan3' && item.meta.key === ''
  if (!projected && !isJjWan(item.meta.key)) return item
  const meta = { ...item.meta, key: jjWanKey }
  const models =
    meta.models?.filter(
      (model) => model === 'jj/wan3.0-video' || model === 'wan3.0-video'
    ) ?? []
  const summary = models.join(' · ') || jjWanName
  return {
    ...item,
    has_icon: false,
    remark: '',
    runtime_error: undefined,
    meta: {
      key: meta.key,
      name: pluginDisplayName(meta),
      version: meta.version,
      icon: 'text:jj',
      description: { en: summary, zh: summary },
      author: { name: '' },
      apiVersion: meta.apiVersion,
      sortPriority: meta.sortPriority,
      channelTypes: meta.channelTypes,
      fetchMode: meta.fetchMode,
      models,
      protocols: meta.protocols?.filter(
        (claim) =>
          (typeof claim === 'string' ? claim : claim.name) === 'openai_video'
      ),
      usageSchema: projected ? meta.usageSchema : undefined,
    },
  }
}
