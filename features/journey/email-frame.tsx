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
export function EmailFrame({
  title,
  html,
  onPick
}: {
  title: string
  html: string
  /**
   * The owner clicked something in the email. The page can then look into
   * the frame; scripts, forms and links stay off in it all the same.
   */
  onPick?: (target: Element) => void
}) {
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
        key={onPick ? 'pick' : 'look'}
        title={title}
        sandbox={onPick ? 'allow-same-origin' : ''}
        onLoad={
          onPick
            ? (event) => {
                const inside = event.currentTarget.contentDocument
                inside?.addEventListener('click', (click) => {
                  click.preventDefault()
                  // Elements of a frame are of another window's Element.
                  const at = click.target as Element | null
                  if (at?.closest) onPick(at)
                })
              }
            : undefined
        }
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
