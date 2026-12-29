'use client'
import { useEffect, useRef, useState } from 'react'
import styles from './journey.module.css'

/** Emails turn to their phone layout at 600 and under. */
const desktop = 660

/**
 * FLOW-119: an email as a computer shows it, filling its pane. In a narrower
 * pane it is drawn at full width and made smaller, never squeezed into its
 * phone layout.
 */
export function EmailFrame({ title, html }: { title: string; html: string }) {
  const pane = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  useEffect(() => {
    if (!pane.current || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width
      if (width) setScale(Math.min(1, width / desktop))
    })
    watch.observe(pane.current)
    return () => watch.disconnect()
  }, [])
  return (
    <div ref={pane} className={styles.frame}>
      <iframe
        title={title}
        sandbox=""
        referrerPolicy="no-referrer"
        srcDoc={html}
        style={{
          width: `${100 / scale}%`,
          height: `${100 / scale}%`,
          transform: `scale(${scale})`
        }}
      />
    </div>
  )
}
