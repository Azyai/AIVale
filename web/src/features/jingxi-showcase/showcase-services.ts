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
import { Cpu, Network, Workflow } from 'lucide-react'

export const showcaseServices = {
  algorithm: {
    title: 'Algorithm adaptation scheduling',
    subtitle: 'Scenario solution factory',
    href: '/algorithm-dispatch',
    icon: Workflow,
  },
  compute: {
    title: 'Compute optimization scheduling',
    subtitle: 'Compute infrastructure and users',
    href: '/compute-dispatch',
    icon: Cpu,
  },
  token: {
    title: 'Token optimization scheduling',
    subtitle: 'Token resource aggregation',
    href: '/token-dispatch',
    icon: Network,
  },
} as const

export type ShowcaseModule = keyof typeof showcaseServices

export const showcaseModules = ['algorithm', 'compute', 'token'] as const
