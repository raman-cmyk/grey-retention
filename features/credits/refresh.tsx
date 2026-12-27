'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

/**
 * The frame every GROS screen shares was drawn before the payment was
 * confirmed, so its out-of-credits bar is read once more.
 */
export function RefreshFrame() {
  const router = useRouter()
  useEffect(() => router.refresh(), [router])
  return null
}
