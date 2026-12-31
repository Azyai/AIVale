import {
  CanvasIcon,
  Film01Icon,
  FolderOpen,
  Network,
  Sparkles,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { Link, useLocation } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { ProfileDropdown } from '@/components/profile-dropdown'
import { ThemeSwitch } from '@/components/theme-switch'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarInset,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar'

import './infinite-canvas.css'

const NAVIGATION = [
  {
    id: 'image',
    label: 'Image generation',
    icon: Sparkles,
    href: '/canvas/image',
  },
  {
    id: 'video',
    label: 'Video generation',
    icon: Film01Icon,
    href: '/canvas/video',
  },
  { id: 'canvas', label: 'Infinite canvas', icon: CanvasIcon, href: '/canvas' },
  {
    id: 'workflow',
    label: 'Workflow',
    icon: Network,
    href: '/canvas/workflow',
  },
  { id: 'assets', label: 'Assets', icon: FolderOpen, href: '/canvas/assets' },
] as const

export function InfiniteCanvasLayout(props: { children: ReactNode }) {
  const { t } = useTranslation()
  const path = useLocation({ select: (location) => location.pathname })
  return (
    <SidebarProvider defaultOpen className='infinite-canvas-product'>
      <InfiniteCanvasSidebar path={path} />
      <SidebarInset
        id='content'
        tabIndex={-1}
        className='infinite-canvas-inset'
      >
        <header className='infinite-canvas-topbar'>
          <div className='flex min-w-0 items-center gap-3'>
            <SidebarTrigger
              className='size-11 md:hidden'
              aria-label={t('Toggle infinite canvas navigation')}
            />
            <div className='min-w-0'>
              <p className='text-muted-foreground text-xs font-medium tracking-wide uppercase'>
                {t('Creative studio')}
              </p>
              <h1 className='truncate text-lg font-semibold'>
                {t('Infinite canvas')}
              </h1>
            </div>
          </div>
          <div className='flex shrink-0 items-center gap-2'>
            <Link
              to='/products/$productId'
              params={{ productId: 'infinite-canvas' }}
              className='text-muted-foreground hover:text-foreground hidden text-sm transition-colors lg:inline'
            >
              {t('Product overview')}
            </Link>
            <ThemeSwitch />
            <ProfileDropdown />
          </div>
        </header>
        <div className='infinite-canvas-stage'>{props.children}</div>
      </SidebarInset>
    </SidebarProvider>
  )
}

function InfiniteCanvasSidebar(props: { path: string }) {
  const { t } = useTranslation()
  const sidebar = useSidebar()
  const closeMobile = () => sidebar.setOpenMobile(false)
  return (
    <Sidebar
      collapsible={sidebar.isMobile ? 'offcanvas' : 'none'}
      className='infinite-canvas-sidebar'
    >
      <SidebarHeader>
        <Link
          to='/canvas'
          className='infinite-canvas-brand'
          onClick={closeMobile}
        >
          <HugeiconsIcon icon={CanvasIcon} aria-hidden='true' />
          <span>
            AIVale <small>{t('Infinite canvas')}</small>
          </span>
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label={t('Infinite canvas navigation')}>
          <SidebarGroup>
            <SidebarMenu>
              {NAVIGATION.map((item) => {
                const active =
                  item.id === 'canvas'
                    ? props.path === '/canvas'
                    : props.path.startsWith(item.href)
                return (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton
                      isActive={active}
                      aria-current={active ? 'page' : undefined}
                      render={<Link to={item.href} onClick={closeMobile} />}
                    >
                      <HugeiconsIcon icon={item.icon} aria-hidden='true' />
                      <span>{t(item.label)}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroup>
        </nav>
      </SidebarContent>
      <SidebarFooter>
        <div className='border-primary/10 rounded-xl border p-3 text-xs'>
          <p className='font-medium'>{t('AIToken billing')}</p>
          <p className='text-muted-foreground mt-1 leading-relaxed'>
            {t(
              'Image, video and copy requests use the signed-in user balance.'
            )}
          </p>
        </div>
      </SidebarFooter>
    </Sidebar>
  )
}
