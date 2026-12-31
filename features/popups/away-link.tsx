'use client'

import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import styles from './panel-rows.module.css'

/**
 * POP-EDIT-001: a page he needs beside the popup (his offers, Klaviyo). It
 * opens in a tab of its own, so nothing he changed here is lost, and coming
 * back reads what he did there.
 */
export function AwayLink({
  href,
  children,
  className = styles.link
}: {
  href: string
  children: ReactNode
  className?: string
}) {
  const router = useRouter()
  const opened = useRef(false)
  useEffect(() => {
    const back = () => {
      if (opened.current && document.visibilityState === 'visible')
        router.refresh()
    }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [router])
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener"
      className={className}
      onClick={() => {
        opened.current = true
      }}
    >
      {children}
      <span className="sr-only"> (opens a new tab)</span>
    </a>
  )
}
