'use client'

import type { Route } from 'next'
import { useSyncExternalStore, type ComponentProps } from 'react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'

/**
 * FLOW-BACK-001: Back on a flow returns to Flows as it was left: the days, the
 * group, Live or Draft and the search. Flows writes down its address here.
 */
const cookie = 'gros-flows-list'
const flows = '/journey'

/** `list`: the address of Flows as it is open; null: forget it. */
export function rememberList(list: string | null) {
  document.cookie = `${cookie}=${encodeURIComponent(list ?? '')}; path=/journey; samesite=lax`
}

const read = () => {
  const value = document.cookie
    .split('; ')
    .find((c) => c.startsWith(`${cookie}=`))
    ?.slice(cookie.length + 1)
  try {
    return value ? decodeURIComponent(value) : ''
  } catch {
    return ''
  }
}
const never = () => () => {}

/** `href` is where Back goes when no list was remembered. */
export function BackLink({ href, ...props }: ComponentProps<typeof Link>) {
  const list = useSyncExternalStore(never, read, () => '')
  // Only ever this one page, whatever the cookie says.
  const known = list === flows || list.startsWith(`${flows}?`)
  return <Link {...props} href={known ? (list as Route) : href} />
}
