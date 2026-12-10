'use client'

import type { Route } from 'next'
import Link, { useLinkStatus } from 'next/link'
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode
} from 'react'
import { cn } from '@/lib/utils'

type NavigationLinkProps = Omit<ComponentProps<typeof Link>, 'href'> & {
  href: Route
  /** Only enable for audited read-only destinations in the main navigation. */
  prefetchOnIntent?: boolean
}

function permitsPrefetch() {
  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string }
    }
  ).connection
  return (
    !connection?.saveData &&
    !['slow-2g', '2g'].includes(connection?.effectiveType ?? '')
  )
}

/** Keep Next's router cache and warm audited destinations before their click. */
export function NavigationLink({
  children,
  className,
  href,
  prefetch,
  prefetchOnIntent = false,
  onMouseEnter,
  onMouseLeave,
  onFocus,
  onTouchStart,
  ...props
}: NavigationLinkProps) {
  const [warmedHref, setWarmedHref] = useState<Route | null>(null)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cancelHover = () => {
    if (hoverTimer.current !== null) clearTimeout(hoverTimer.current)
    hoverTimer.current = null
  }
  useEffect(
    () => () => {
      if (hoverTimer.current !== null) clearTimeout(hoverTimer.current)
    },
    [href]
  )
  const canWarm =
    prefetchOnIntent && prefetch !== false && props['aria-current'] !== 'page'
  const warm = () => {
    if (canWarm && permitsPrefetch()) setWarmedHref(href)
  }
  return (
    <Link
      {...props}
      href={href}
      prefetch={canWarm && warmedHref === href ? true : prefetch}
      onMouseEnter={(event) => {
        onMouseEnter?.(event)
        if (!event.defaultPrevented && canWarm && permitsPrefetch()) {
          cancelHover()
          hoverTimer.current = setTimeout(warm, 100)
        }
      }}
      onMouseLeave={(event) => {
        cancelHover()
        onMouseLeave?.(event)
      }}
      onFocus={(event) => {
        onFocus?.(event)
        if (!event.defaultPrevented) warm()
      }}
      onTouchStart={(event) => {
        onTouchStart?.(event)
        if (!event.defaultPrevented) warm()
      }}
      className={cn(
        'relative has-[[data-navigation-pending]]:cursor-wait has-[[data-navigation-pending]]:outline-2 has-[[data-navigation-pending]]:outline-offset-2',
        className
      )}
    >
      <LinkContent>{children}</LinkContent>
    </Link>
  )
}

function LinkContent({ children }: { children: ReactNode }) {
  const { pending } = useLinkStatus()
  return (
    <>
      {children}
      {pending ? (
        <span data-navigation-pending role="status" className="sr-only">
          Opening…
        </span>
      ) : null}
    </>
  )
}
