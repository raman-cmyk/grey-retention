'use client'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

/** Reads the page again when the owner comes back from Claude. */
export function FreshOnReturn() {
  const router = useRouter()
  useEffect(() => {
    const back = () => {
      if (!document.hidden) router.refresh()
    }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [router])
  return null
}
