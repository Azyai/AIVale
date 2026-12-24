/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import {
  isJjWan,
  jjWanDisplayText,
  jjWanName,
  pluginDisplayKey,
} from '@/features/task-plugins/lib/plugin-display'

import type { TaskLog, TaskPluginInfo, TaskPluginRuntimeInfo } from '../types'

// A display copy only. Usage schema lookups still need the original plugin key.
export function displayLogPlugin(
  plugin?: TaskPluginInfo,
  platform?: string
): TaskPluginInfo | undefined {
  if (!plugin || !isJjWan(plugin.key || platform)) return plugin
  return { key: 'jj', name: jjWanName, version: plugin.version }
}

// Older hosts ignore view=dashboard. Normalize once for the table, mobile
// cards and the detail dialog without reconstructing missing audit fields.
export function dashboardTaskLog(log: TaskLog): TaskLog {
  const admin = log.admin_info
  const runtime = log.root_info?.task_plugin
  if (
    !isJjWan(log.platform) &&
    !isJjWan(admin?.task_plugin?.key) &&
    !isJjWan(runtime?.key)
  ) {
    return log
  }
  const display = {
    ...log,
    platform: pluginDisplayKey(log.platform),
    fail_reason: log.fail_reason && jjWanDisplayText(log.fail_reason),
    result_url: undefined,
  }
  if (admin) {
    const path = admin.request_path
    display.admin_info = {
      ...admin,
      task_plugin: displayLogPlugin(admin.task_plugin, log.platform),
      request_path: path && jjWanDisplayText(path) !== path ? undefined : path,
    }
  }
  if (runtime && isJjWan(runtime.key)) {
    display.root_info = {
      ...log.root_info,
      task_plugin: { ...runtime, key: pluginDisplayKey(runtime.key) },
    }
  }
  return display
}

export interface TaskDetailAccess {
  plugin?: TaskPluginInfo
  runtime?: TaskPluginRuntimeInfo
  upstreamTaskId?: string
  nodeName?: string
}

export function resolveTaskDetailAccess(
  log: TaskLog,
  isAdmin: boolean,
  isRoot: boolean
): TaskDetailAccess {
  if (!isAdmin) return {}

  const access: TaskDetailAccess = {
    plugin: log.admin_info?.task_plugin,
  }
  if (!isRoot) return access

  access.runtime = log.root_info?.task_plugin
  access.upstreamTaskId = log.root_info?.upstream_task_id
  access.nodeName = log.root_info?.node_name
  return access
}
