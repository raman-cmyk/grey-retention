'use client'

import { useEffect, useState } from 'react'
import { Mark } from '@/components/gros/mark'
import styles from './setup.module.css'

const words = ['Learning', 'Internalizing', 'Distilling', 'Connecting the dots']

/** An activity state, never a timer for how far the real work has progressed. */
export function SetupActivity({
  working,
  source
}: {
  working: boolean
  source: string
}) {
  const [word, setWord] = useState(0)
  useEffect(() => {
    if (!working) return
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let timer: ReturnType<typeof setInterval> | undefined
    const update = () => {
      if (timer) clearInterval(timer)
      timer = undefined
      if (!motion?.matches)
        timer = setInterval(() => {
          if (document.visibilityState !== 'hidden')
            setWord((previous) => (previous + 1) % words.length)
        }, 3200)
    }
    update()
    motion?.addEventListener('change', update)
    return () => {
      if (timer) clearInterval(timer)
      motion?.removeEventListener('change', update)
    }
  }, [working])
  return (
    <div className={styles.activity} aria-busy={working}>
      <span aria-hidden className={styles.activityMark}>
        <Mark size={36} decorative />
        {working ? <span className={styles.activityLine} /> : null}
      </span>
      <div>
        <p aria-hidden className={styles.activityWord}>
          <span key={working ? word : 'waiting'} className={styles.word}>
            {working ? words[word] : 'Queued up'}
          </span>
          <span className={styles.ellipsis}>…</span>
        </p>
        <p role="status" className={styles.activitySource}>
          {source}
        </p>
      </div>
    </div>
  )
}
