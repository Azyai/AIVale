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
  Activity,
  Box,
  Brush,
  ClipboardList,
  FileText,
  FlaskConical,
  Key,
  LayoutDashboard,
  ListTodo,
  MessageSquare,
  Network,
  PlugZap,
  Radio,
  ServerCog,
  Settings,
  ShieldCheck,
  Ticket,
  User,
  Users,
  Wallet,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { SidebarData } from '@/components/layout/types'
import { useSiteAccess } from '@/features/sites/access'
import { ROLE } from '@/lib/roles'

/**
 * Root navigation groups for the application sidebar.
 *
 * These are shown when the URL does not match any nested sidebar view
 * registered in `layout/lib/sidebar-view-registry.ts`.
 */
export function useSidebarData(): SidebarData {
  const { t } = useTranslation()
  const siteAccess = useSiteAccess()

  return {
    navGroups: [
      {
        id: 'creation',
        title: t('Create'),
        items: [
          {
            title: t('Playground'),
            url: '/playground',
            icon: FlaskConical,
          },
          {
            title: t('Infinite canvas'),
            url: '/canvas',
            icon: Brush,
          },
          {
            title: t('Workflow'),
            url: '/canvas/workflow',
            icon: Network,
          },
        ],
      },
      {
        id: 'chat',
        title: t('Chat'),
        items: [
          {
            title: t('Chat'),
            icon: MessageSquare,
            type: 'chat-presets',
          },
        ],
      },
      {
        id: 'general',
        title: t('General'),
        items: [
          {
            title: t('Overview'),
            url: '/dashboard/overview',
            icon: Activity,
          },
          {
            title: t('Dashboard'),
            url: '/dashboard/models',
            icon: LayoutDashboard,
          },
          {
            title: t('API Keys'),
            url: '/keys',
            icon: Key,
          },
          {
            title: t('Usage Logs'),
            url: '/usage-logs/common',
            icon: FileText,
          },
          {
            title: t('Audit Logs'),
            url: '/usage-logs/audit',
            icon: ClipboardList,
          },
          {
            title: t('Task Logs'),
            url: '/usage-logs/task',
            activeUrls: ['/usage-logs/drawing'],
            configUrls: ['/usage-logs/drawing', '/usage-logs/task'],
            icon: ListTodo,
          },
        ],
      },
      {
        id: 'personal',
        title: t('Personal'),
        items: [
          {
            title: t('Wallet'),
            url: '/wallet',
            icon: Wallet,
          },
          {
            title: t('My Team'),
            url: '/team',
            icon: Users,
          },
          {
            title: t('Profile'),
            url: '/profile',
            icon: User,
          },
          {
            title: t('Security & Access'),
            url: '/security',
            icon: ShieldCheck,
          },
        ],
      },
      {
        id: 'admin',
        title: t('Admin'),
        items: [
          ...(siteAccess.canManageSites
            ? [
                {
                  title: t('Managed sites'),
                  url: '/sites',
                  icon: ServerCog,
                  requiredRole: ROLE.SUPER_ADMIN,
                },
              ]
            : []),
          ...(siteAccess.canManageBrand
            ? [
                {
                  title: t('Site branding'),
                  url: '/site-settings',
                  icon: Settings,
                },
              ]
            : []),
          {
            title: t('Channels'),
            url: '/channels',
            requiredRole: ROLE.SUPER_ADMIN,
            icon: Radio,
          },
          {
            title: t('Models'),
            url: '/models/metadata',
            requiredRole: ROLE.SUPER_ADMIN,
            icon: Box,
          },
          {
            title: t('Organizations and users'),
            url: '/users',
            icon: Users,
          },
          {
            title: t('Redemption Codes'),
            url: '/redemption-codes',
            requiredRole: ROLE.SUPER_ADMIN,
            icon: Ticket,
          },
          {
            title: t('Teams'),
            url: '/teams',
            requiredRole: ROLE.SUPER_ADMIN,
            icon: Users,
          },
          {
            title: t('System Info'),
            url: '/system-info',
            icon: ServerCog,
            requiredRole: ROLE.SUPER_ADMIN,
          },
          {
            title: t('Task Plugins'),
            url: '/task-plugins',
            icon: PlugZap,
            requiredRole: ROLE.SUPER_ADMIN,
          },
          ...(siteAccess.siteId === 0
            ? [
                {
                  title: t('System Settings'),
                  url: '/system-settings/site',
                  activeUrls: ['/system-settings'],
                  icon: Settings,
                  requiredRole: ROLE.SUPER_ADMIN,
                },
              ]
            : []),
        ],
      },
    ],
  }
}
