'use client'

import type { Route } from 'next'
import Link, { useLinkStatus } from 'next/link'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Keep normal Next navigation/prefetching, and acknowledge a pending click. */
export function NavigationLink({
  children,
  className,
  ...props
}: Omit<ComponentProps<typeof Link>, 'href'> & { href: Route }) {
  return (
    <Link
      {...props}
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
