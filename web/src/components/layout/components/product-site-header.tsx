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
import { Link, useLocation } from '@tanstack/react-router'
import { Menu, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { LanguageSwitcher } from '@/components/language-switcher'
import { NotificationPopover } from '@/components/notification-popover'
import { ProfileDropdown } from '@/components/profile-dropdown'
import { ThemeSwitch } from '@/components/theme-switch'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import {
  usePlatformCatalog,
  type CatalogLink,
  type ProductDefinition,
} from '@/features/platform-catalog'
import { useNotifications } from '@/hooks/use-notifications'
import { useSystemConfig } from '@/hooks/use-system-config'
import {
  DEFAULT_LOGO,
  DEFAULT_SYSTEM_NAME,
  SHOW_SYSTEM_LOGO,
} from '@/lib/constants'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import { BrandLockup, BrandOrb, HeaderLogo } from './header-logo'

export type ProductSiteNavigationLink = CatalogLink & {
  search?: Record<string, string | undefined>
  currentSection?: boolean
}

type ProductSiteIdentity =
  | Pick<ProductDefinition, 'id' | 'titleKey' | 'overviewHref'>
  | { id: 'business'; titleKey: string; overviewHref: '/business' }

type ProductSiteHeaderProps = {
  product: ProductSiteIdentity
  className?: string
  navigationLinks?: readonly ProductSiteNavigationLink[]
  variant?: 'public' | 'console'
  showNavigation?: boolean
  showAuthButtons?: boolean
  showNotifications?: boolean
  navContent?: ReactNode
  rightContent?: ReactNode
}

function ProductSiteLinks(props: {
  links: readonly ProductSiteNavigationLink[]
  mobile?: boolean
  onSelect?: () => void
}) {
  const { t } = useTranslation()
  return props.links.map((link) => {
    const className = cn(
      'text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-lg transition-colors duration-200 focus-visible:ring-2 focus-visible:outline-none motion-reduce:transition-none',
      props.mobile
        ? 'flex min-h-11 items-center py-3 text-base font-medium'
        : 'shrink-0 px-1.5 py-3 text-sm whitespace-nowrap 2xl:px-2.5 2xl:text-base'
    )
    if (link.external) {
      return (
        <a
          key={link.id}
          href={link.href}
          target='_blank'
          rel='noopener noreferrer'
          className={className}
          onClick={props.onSelect}
        >
          {t(link.titleKey)}
        </a>
      )
    }
    return (
      <Link
        key={link.id}
        to={link.href}
        hash={link.hash}
        search={link.search}
        activeOptions={{
          exact: !['pricing', 'console', 'agent-platform'].includes(link.id),
          includeSearch: link.search !== undefined,
          includeHash: link.hash !== undefined,
        }}
        onClick={props.onSelect}
        aria-current={link.currentSection ? 'location' : undefined}
        className={cn(
          className,
          link.currentSection &&
            'text-foreground font-semibold underline underline-offset-4',
          'data-[status=active]:text-foreground data-[status=active]:font-semibold data-[status=active]:underline data-[status=active]:underline-offset-4'
        )}
      >
        {t(link.titleKey)}
      </Link>
    )
  })
}

export function ProductSiteHeader(props: ProductSiteHeaderProps) {
  const { t } = useTranslation()
  const location = useLocation()
  const catalog = usePlatformCatalog()
  const { systemName, logo, loading, logoLoaded, siteId } = useSystemConfig()
  const user = useAuthStore((state) => state.auth.user)
  const notifications = useNotifications()
  const [scrolled, setScrolled] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const isAIToken = props.product.id === 'aitoken'
  const isConsole = props.variant === 'console'
  const homeHref =
    props.product.id === 'agent-scheduling'
      ? '/resources'
      : props.product.overviewHref
  const coversDarkOverview =
    !isConsole &&
    location.pathname === homeHref &&
    (props.product.id === 'model-library' || props.product.id === 'compute')
  const productName = t(props.product.titleKey)
  const usesBrandLockup =
    !siteId &&
    systemName === DEFAULT_SYSTEM_NAME &&
    isAIToken &&
    logo.split('?')[0] === DEFAULT_LOGO
  const links: ProductSiteNavigationLink[] = []

  if (props.navigationLinks) {
    links.push(...props.navigationLinks)
  } else if (isAIToken) {
    if (catalog.homeLink) {
      links.push({ id: 'home', href: homeHref, titleKey: 'Home' })
    }
    if (catalog.consoleLink) links.push(catalog.consoleLink)
    if (catalog.apiModelsLink) links.push(catalog.apiModelsLink)
    const rankings = catalog.developerLinks.find(
      (link) => link.id === 'rankings'
    )
    const docs = catalog.developerLinks.find((link) => link.id === 'docs')
    if (rankings) links.push(rankings)
    if (docs) links.push({ ...docs, titleKey: 'Docs' })
    if (catalog.aboutLink) {
      links.push({ ...catalog.aboutLink, href: '/products/aitoken/about' })
    }
  } else {
    links.push({
      id: 'overview',
      href:
        props.product.id === 'agent-scheduling' &&
        location.pathname === props.product.overviewHref
          ? props.product.overviewHref
          : homeHref,
      titleKey:
        props.product.id === 'agent-scheduling' ? 'Resource Hall' : 'Overview',
    })
    if (props.product.id === 'agent-scheduling') {
      links.push(
        { id: 'skills', href: '/resources/skill', titleKey: 'Skills' },
        { id: 'tools', href: '/resources/tool', titleKey: 'Tools' },
        { id: 'mcp', href: '/resources/mcp', titleKey: 'MCP' }
      )
    }
    if (props.product.id === 'compute') {
      links.push({
        id: 'compute-market',
        href: '/compute-market',
        titleKey: 'Compute market',
      })
    }
    if (props.product.id === 'model-library') {
      links.push(
        {
          id: 'model-catalog',
          href: '/products/model-library/catalog',
          titleKey: 'Model catalog',
          currentSection: location.pathname.startsWith(
            '/products/model-library/models/'
          ),
        },
        {
          id: 'model-selection-guide',
          href: '/products/model-library/guide',
          titleKey: 'Model selection guide',
        }
      )
    } else if (
      props.product.id !== 'compute' &&
      props.product.id !== 'workbench' &&
      props.product.id !== 'agent-scheduling' &&
      props.product.id !== 'knowledge'
    ) {
      links.push(
        {
          id: 'capabilities',
          href: homeHref,
          hash: 'product-scope-heading',
          titleKey: 'Capabilities',
        },
        {
          id: 'getting-started',
          href: homeHref,
          hash: 'product-path-heading',
          titleKey: 'Getting started',
        }
      )
    }
  }

  if (!props.navigationLinks && !isAIToken) {
    const operation = catalog.products.find(
      (product) => product.id === props.product.id
    )?.operation
    if (operation && operation.href !== homeHref) links.push(operation)
  }

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => setMobileOpen(false), [location.href])

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 80rem)')
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setMobileOpen(false)
    }
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [])

  let brand = (
    <span className='text-base font-bold tracking-tight md:text-[1.375rem]'>
      {productName}
    </span>
  )
  if (SHOW_SYSTEM_LOGO && usesBrandLockup) {
    brand = (
      <>
        <span className='flex h-11 shrink-0 items-center transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none md:h-16'>
          {loading ? (
            <Skeleton className='h-full w-36 rounded-lg' />
          ) : (
            <BrandLockup />
          )}
        </span>
        <span className='sr-only'>{systemName}</span>
      </>
    )
  } else if (SHOW_SYSTEM_LOGO) {
    brand = (
      <>
        <span className='flex size-9 shrink-0 items-center justify-center md:size-14 xl:size-9 2xl:size-14'>
          {isAIToken || siteId ? (
            <HeaderLogo
              src={logo}
              alt=''
              loading={loading}
              logoLoaded={logoLoaded}
            />
          ) : (
            <BrandOrb className='size-full' />
          )}
        </span>
        <span className='max-w-56 truncate text-base font-bold tracking-tight md:max-w-xs md:text-[1.375rem]'>
          {isAIToken || siteId ? systemName : productName}
        </span>
      </>
    )
  }

  let authContent = (
    <Link
      to='/sign-in'
      className={cn(
        buttonVariants({
          size: 'sm',
          className:
            'bg-foreground text-background hover:bg-foreground/90 h-11 shrink-0 rounded-full px-4 text-sm font-medium 2xl:px-6 2xl:text-base',
        })
      )}
    >
      {t('Sign in')}
    </Link>
  )
  if (user) authContent = <ProfileDropdown />
  if (loading) authContent = <Skeleton className='h-11 w-24 rounded-full' />

  return (
    <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
      <header
        className={cn(
          'pointer-events-none top-0 h-[var(--app-header-height)]',
          isConsole ? 'sticky z-50 w-full shrink-0' : 'fixed inset-x-0 z-50',
          props.className
        )}
      >
        <div
          data-slot='product-header-surface'
          className={cn(
            'pointer-events-auto bg-background/70 border-border/60 h-full backdrop-blur-xl transition-[background-color,border-color,box-shadow] duration-300 motion-reduce:transition-none dark:border-white/15 dark:bg-white/5',
            coversDarkOverview && 'bg-background/95',
            scrolled &&
              'bg-background/90 border-b shadow-[0_1px_16px_-8px_rgba(0,0,0,0.15)] dark:bg-white/10'
          )}
        >
          <div className='flex h-full w-full items-center justify-between gap-3 px-5 2xl:px-8'>
            <Link
              {...(props.product.id === 'business'
                ? { to: '/business', search: { area: undefined } }
                : {
                    to: '/products/$productId',
                    params: { productId: props.product.id },
                  })}
              aria-label={productName}
              className='group focus-visible:ring-ring flex min-h-11 min-w-0 items-center gap-3 rounded-lg focus-visible:ring-2 focus-visible:outline-none md:gap-4'
            >
              {brand}
            </Link>
            {props.navContent != null && (
              <div className='flex min-w-0 items-center'>
                {props.navContent}
              </div>
            )}
            <div className='hidden min-w-0 items-center gap-1 xl:flex'>
              {props.navContent == null && props.showNavigation !== false && (
                <nav
                  aria-label={t('{{product}} product navigation', {
                    product: productName,
                  })}
                  className='flex min-w-0 items-center gap-0.5 overflow-x-auto overscroll-x-contain'
                >
                  <ProductSiteLinks links={links} />
                </nav>
              )}
              {props.rightContent == null && (
                <>
                  <div
                    aria-hidden='true'
                    className='bg-border/40 mx-1.5 h-6 w-px shrink-0 2xl:mx-2.5'
                  />
                  <LanguageSwitcher />
                  <ThemeSwitch />
                  {props.showNotifications !== false && (
                    <NotificationPopover
                      open={notifications.popoverOpen}
                      onOpenChange={notifications.setPopoverOpen}
                      unreadCount={notifications.unreadCount}
                      activeTab={notifications.activeTab}
                      onTabChange={notifications.setActiveTab}
                      notice={notifications.notice}
                      announcements={notifications.announcements}
                      loading={notifications.loading}
                    />
                  )}
                  <div
                    aria-hidden='true'
                    className='bg-border/40 mx-1.5 h-6 w-px'
                  />
                  {props.showAuthButtons !== false && authContent}
                </>
              )}
            </div>
            {props.rightContent != null && (
              <div className='ms-auto flex shrink-0 items-center gap-1'>
                {props.rightContent}
              </div>
            )}
            <div className='flex shrink-0 items-center gap-2 xl:hidden'>
              {props.rightContent == null && (
                <>
                  <ThemeSwitch />
                  {props.showAuthButtons !== false && user && (
                    <ProfileDropdown />
                  )}
                </>
              )}
              {props.navContent == null && props.showNavigation !== false && (
                <SheetTrigger
                  render={
                    <Button
                      type='button'
                      variant='ghost'
                      size='icon'
                      className='size-11'
                    />
                  }
                  aria-label={t('Toggle navigation menu')}
                >
                  <Menu className='size-5' aria-hidden='true' />
                </SheetTrigger>
              )}
            </div>
          </div>
        </div>
      </header>
      <SheetContent
        side='top'
        showCloseButton={false}
        className='bg-background/98 inset-0 h-dvh gap-0 border-0 px-8 pb-10 backdrop-blur-2xl motion-reduce:transition-none'
      >
        <SheetHeader className='flex min-h-[var(--app-header-height)] flex-row items-center justify-between gap-4 px-0 py-2'>
          <SheetTitle>{productName}</SheetTitle>
          <SheetClose
            render={<Button variant='ghost' size='icon' className='size-11' />}
            aria-label={t('Close')}
          >
            <X className='size-5' aria-hidden='true' />
          </SheetClose>
        </SheetHeader>
        <nav
          aria-label={t('{{product}} product navigation', {
            product: productName,
          })}
          className='min-h-0 flex-1 overflow-y-auto overscroll-contain pt-6'
        >
          <ProductSiteLinks
            links={links}
            mobile
            onSelect={() => setMobileOpen(false)}
          />
        </nav>
        <div className='mt-6 flex items-center justify-between gap-4'>
          <LanguageSwitcher />
          {props.rightContent == null &&
            props.showAuthButtons !== false &&
            (user ? (
              <ProfileDropdown />
            ) : (
              <Link
                to='/sign-in'
                onClick={() => setMobileOpen(false)}
                className={cn(
                  buttonVariants({
                    className:
                      'bg-foreground text-background hover:bg-foreground/90 h-11 rounded-full px-6',
                  })
                )}
              >
                {t('Sign in')}
              </Link>
            ))}
        </div>
      </SheetContent>
    </Sheet>
  )
}
