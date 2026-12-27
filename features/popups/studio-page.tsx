import type { ReactNode } from 'react'
import { grosRoot } from '@/components/gros/font'
import styles from './studio.module.css'

/** POP-UX-201: a popup screen's page: the dialog on the soft grey canvas. */
export function StudioPage({ children }: { children: ReactNode }) {
  return (
    <div className={grosRoot('min-h-dvh')}>
      <main id="main-content" tabIndex={-1} className={styles.overlay}>
        {children}
      </main>
    </div>
  )
}
