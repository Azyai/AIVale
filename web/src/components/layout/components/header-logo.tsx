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
import logoLockupDark from '@/assets/logo-lockup-dark.png'
import logoLockupLight from '@/assets/logo-lockup-light.png'
import { cn } from '@/lib/utils'

interface HeaderLogoProps {
  src: string
  alt?: string
  loading: boolean
  logoLoaded: boolean
  className?: string
}

/**
 * Brand orb rebuilt from the brand palette with CSS gradients (`.brand-orb`):
 * vector-crisp, transparent and identical on light and dark themes.
 */
export function BrandOrb(props: { className?: string }) {
  return (
    <span
      aria-hidden='true'
      className={cn('brand-orb shrink-0', props.className)}
    />
  )
}

/**
 * Header brand lockup: the complete mark + original 京西智库 wordmark and
 * tagline, rendered as a single image so the typography and spacing match the
 * supplied logo. Separate light/dark renders keep the text legible on both
 * themes; object-contain means the lockup is never cropped.
 */
export function BrandLockup({ className }: { className?: string }) {
  const imgClassName = cn(
    'h-11 w-auto shrink-0 object-contain md:h-16',
    className
  )
  return (
    <>
      <img
        src={logoLockupLight}
        alt=''
        aria-hidden='true'
        className={cn(imgClassName, 'dark:hidden')}
      />
      <img
        src={logoLockupDark}
        alt=''
        aria-hidden='true'
        className={cn(imgClassName, 'hidden dark:block')}
      />
    </>
  )
}

/**
 * Logo component for header with loading state
 * Shows image only when fully loaded for smooth UX
 */
export function HeaderLogo({
  src,
  alt = 'logo',
  loading,
  logoLoaded,
  className,
}: HeaderLogoProps) {
  return (
    <img
      src={src || undefined}
      alt={alt}
      className={cn(
        'size-full object-contain transition-opacity duration-200',
        !loading && logoLoaded ? 'opacity-100' : 'opacity-0',
        className
      )}
    />
  )
}
