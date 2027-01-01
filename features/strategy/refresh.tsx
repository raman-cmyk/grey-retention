'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

/**
 * While the planner or an email's agents work, the Plan screen reads itself
 * again every few seconds (at most two minutes, never while the tab is
 * hidden, and once more when the tab comes back), and says when it is slow. Keyed by what is working, so a new
 * build starts a fresh two minutes. `tries` makes it longer, where the
 * work itself takes longer (the first read of a store).
 */
export function KeepFresh({ tries: most = 40 }: { tries?: number } = {}) {
  const router = useRouter()
  const [slow, setSlow] = useState(false)
  const [pending, startTransition] = useTransition()
  const refreshing = useRef(false)
  // A route refresh can take longer than the polling interval. Keep one
  // refresh in flight, including repeated visibility events in one tick.
  useEffect(() => {
    refreshing.current = pending
  })
  useEffect(() => {
    let tries = 0
    const refresh = () => {
      if (document.hidden || refreshing.current) return
      refreshing.current = true
      startTransition(() => router.refresh())
    }
    const timer = setInterval(() => {
      tries++
      if (tries === 10) setSlow(true)
      if (tries >= most) clearInterval(timer)
      refresh()
    }, 3000)
    // Back on the tab: read it once more, even after the two minutes.
    const back = () => {
      refresh()
    }
    document.addEventListener('visibilitychange', back)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', back)
    }
  }, [router, startTransition, most])
  return slow ? (
    <p role="status" className="type-caption text-[var(--stone)]">
      This is taking longer than usual. You can leave this page and come back.
    </p>
  ) : null
}
