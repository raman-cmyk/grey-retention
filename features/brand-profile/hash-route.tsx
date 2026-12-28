'use client'

import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { anchorPart } from './tabs'

/**
 * A link saved while Brand was one page (`/brand#colors`) opens the part
 * that holds it now (`/brand/look#colors`). The server never sees the part
 * after `#`, so this runs in the browser, once, on Overview.
 */
export function HashRoute() {
  const router = useRouter()
  useEffect(() => {
    const anchor = window.location.hash.slice(1)
    const part = anchorPart[anchor]
    if (!part) return
    const query = window.location.search
    router.replace(
      `/brand/${part}${query}${anchor === part || (part === 'photos' && anchor === 'images') ? '' : `#${anchor}`}` as Route
    )
  }, [router])
  return null
}
