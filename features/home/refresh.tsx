'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'

/** Refresh server reads while retaining the unsent composer and local setup. */
export function RefreshHome() {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => start(() => router.refresh())}
      className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--forest)] underline underline-offset-4 disabled:opacity-50"
    >
      {pending ? 'Refreshing…' : 'Try again'}
    </button>
  )
}
