'use client'

import type { Route } from 'next'
import { useEffect, useSyncExternalStore, type ComponentProps } from 'react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'

/**
 * FLOW-BACK-001: Back on a flow returns to the list it was opened from. Live
 * flows writes down its address here; every other tab of Flows wipes it, and
 * then Back opens Journey, which finds its own part again (last-stage.tsx).
 */
const cookie = 'gros-flows-list'
const live = '/journey/live'

/** `list`: the address of Live flows as it is open; null: another tab. */
export function rememberList(list: string | null) {
  document.cookie = `${cookie}=${encodeURIComponent(list ?? '')}; path=/journey; samesite=lax`
}

export function ForgetList() {
  useEffect(() => rememberList(null), [])
  return null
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
  const known = list === live || list.startsWith(`${live}?`)
  return <Link {...props} href={known ? (list as Route) : href} />
}
