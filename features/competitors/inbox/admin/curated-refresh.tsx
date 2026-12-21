'use client'
import { useEffect, useTransition } from 'react'
import { useRouter } from 'next/navigation'

/** Pick up Sheet ratings while open, without interrupting an edited field. */
export function CuratedRefresh() {
  const router = useRouter()
  const [pending, start] = useTransition()
  useEffect(() => {
    const tick = () => {
      if (
        pending ||
        document.visibilityState !== 'visible' ||
        document.activeElement?.matches(
          'input:not([type="submit"]),select,textarea'
        )
      )
        return
      start(() => router.refresh())
    }
    const timer = setInterval(tick, 45_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [pending, router])
  return null
}
