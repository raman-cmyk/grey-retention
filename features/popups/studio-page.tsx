'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { grosRoot } from '@/components/gros/font'
import styles from './studio.module.css'

/**
 * POP-UX-201: a popup screen's window. POP-BACK-001: it opens over the
 * Popups page, which the layout keeps behind it, dimmed.
 */
export function StudioPage({ children }: { children: ReactNode }) {
  const window = useRef<HTMLElement>(null)
  // The page behind cannot be used now: the keyboard starts in the window.
  useEffect(() => {
    const own = window.current
    if (own && !own.contains(document.activeElement))
      own.focus({ preventScroll: true })
  }, [])
  return (
    <div className={grosRoot(styles.window)}>
      <main ref={window} tabIndex={-1} className={styles.overlay}>
        {children}
      </main>
    </div>
  )
}
