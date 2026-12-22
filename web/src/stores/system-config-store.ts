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
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { DEFAULT_SYSTEM_NAME, DEFAULT_LOGO } from '@/lib/constants'
import { documentSiteId } from '@/lib/site-identity'
import {
  DEFAULT_SITE_THEME,
  parseSiteThemeDefaults,
  type SiteThemeDefaults,
} from '@/lib/theme-customization'

export type CurrencyDisplayType = 'USD' | 'CNY' | 'TOKENS' | 'CUSTOM'

export interface CurrencyConfig {
  /** Whether to render quota values as currency instead of raw units */
  displayInCurrency: boolean
  /** Currency presentation strategy configured by the admin */
  quotaDisplayType: CurrencyDisplayType
  /** Number of quota units that equal one USD */
  quotaPerUnit: number
  /** Exchange rate from USD to the configured local currency */
  usdExchangeRate: number
  /** Custom currency symbol configured by the admin (used when type === CUSTOM) */
  customCurrencySymbol: string
  /** Exchange rate from USD to the custom currency (used when type === CUSTOM) */
  customCurrencyExchangeRate: number
}

export interface SystemConfig {
  siteId?: number
  siteRevision?: number
  favicon?: string
  homeTitle?: string
  homeDescription?: string
  footerText?: string
  systemName: string
  logo: string
  footerHtml?: string
  demoSiteEnabled?: boolean
  displayTokenStatEnabled?: boolean
  /** Login page left panel overrides (empty string → built-in defaults) */
  loginPanelTitle?: string
  loginPanelDescription?: string
  loginPanelMedia?: string
  /** Newline-separated tag labels shown at the bottom of the left panel */
  loginPanelTags?: string
  /** JSON string array of model names pinned to the pricing featured strip */
  pricingFeaturedModels?: string
  /** Site-wide theme defaults (系统设置 → 站点与品牌 → 主题设置) */
  themeDefaults?: SiteThemeDefaults
  currency: CurrencyConfig
}

export const DEFAULT_CURRENCY_CONFIG: CurrencyConfig = {
  displayInCurrency: true,
  quotaDisplayType: 'USD',
  quotaPerUnit: 500000,
  usdExchangeRate: 1,
  customCurrencySymbol: '¤',
  customCurrencyExchangeRate: 1,
}

interface SystemConfigState {
  config: SystemConfig
  loading: boolean
  loadedLogoUrl: string
  setConfig: (config: Partial<SystemConfig>) => void
  setLoadedLogoUrl: (url: string) => void
  setLoading: (loading: boolean) => void
}

const initialSiteId = documentSiteId() ?? 0

/**
 * System configuration store with automatic persistence
 * Manages system name, logo, footer HTML and loading states
 */
export const useSystemConfigStore = create<SystemConfigState>()(
  persist(
    (set) => ({
      config: {
        siteId: initialSiteId,
        siteRevision: 0,
        systemName: initialSiteId > 0 ? document.title : DEFAULT_SYSTEM_NAME,
        logo: initialSiteId > 0 ? '' : DEFAULT_LOGO,
        currency: { ...DEFAULT_CURRENCY_CONFIG },
        themeDefaults: { ...DEFAULT_SITE_THEME },
      },
      loading: true,
      loadedLogoUrl: DEFAULT_LOGO,
      setConfig: (newConfig) =>
        set((state) => ({
          config: {
            ...state.config,
            ...newConfig,
            currency: {
              ...state.config.currency,
              ...newConfig.currency,
            },
          },
        })),
      setLoadedLogoUrl: (url) => set({ loadedLogoUrl: url }),
      setLoading: (loading) => set({ loading }),
    }),
    {
      name: 'system-config-storage',
      merge: (persisted, current) => {
        const saved = persisted as Partial<SystemConfigState> | undefined
        const siteId = documentSiteId()
        if (
          !saved?.config ||
          siteId === undefined ||
          (saved.config.siteId ?? 0) !== siteId
        ) {
          return current
        }
        return {
          ...current,
          ...saved,
          config: {
            ...current.config,
            ...saved.config,
            themeDefaults: parseSiteThemeDefaults(saved.config.themeDefaults),
          },
        }
      },
      partialize: (state) => ({
        config: state.config,
        loadedLogoUrl: state.loadedLogoUrl,
      }),
    }
  )
)

// Selector helpers for convenience
export const getSystemName = () =>
  useSystemConfigStore.getState().config.systemName

export const getLogo = () => useSystemConfigStore.getState().config.logo

export const getFooterHtml = () =>
  useSystemConfigStore.getState().config.footerHtml

/**
 * Site theme defaults with a stable fallback for persisted snapshots that
 * predate the field (themeDefaults is optional on SystemConfig).
 */
export const getSiteThemeDefaults = (): SiteThemeDefaults =>
  useSystemConfigStore.getState().config.themeDefaults ?? DEFAULT_SITE_THEME

/**
 * Hook variant of {@link getSiteThemeDefaults} for components that must
 * re-render when the admin updates the site theme.
 */
export function useSiteThemeDefaults(): SiteThemeDefaults {
  return useSystemConfigStore(
    (state) => state.config.themeDefaults ?? DEFAULT_SITE_THEME
  )
}
