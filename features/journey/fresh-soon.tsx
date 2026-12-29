'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

/** Seconds between the looks; a store with many flows takes about 25. */
const waits = [5, 7, 10, 15, 20]

/**
 * FLOW-SPEED-001: the page shows the last read from Klaviyo. This says from
 * when, and shows the new one when it is there. It leaves the page with it.
 */
export function FreshSoon({ ago }: { ago: string }) {
  const router = useRouter()
  const [looks, setLooks] = useState(0)
  const wait = waits[looks]
  useEffect(() => {
    if (wait === undefined) return
    const timer = setTimeout(() => {
      setLooks((n) => n + 1)
      // Not while nobody looks: opening the page again reads it anyway.
      if (!document.hidden) router.refresh()
    }, wait * 1000)
    return () => clearTimeout(timer)
  }, [wait, router])
  return (
    <p role="status" className="type-caption text-[var(--stone)]">
      From Klaviyo, {ago}
      {wait === undefined ? '' : '. Getting the newest now'}
    </p>
  )
}
