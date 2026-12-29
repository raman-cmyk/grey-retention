import { LoadingSignal } from '@/components/gros/loading-signal'
import { grosRoot } from '@/components/gros/font'
import styles from './studio.module.css'

/**
 * A popup window is opening: the page dims at once. No `<main>`: while the
 * window streams in, Next keeps it hidden beside this.
 */
export function WindowLoading() {
  return (
    <div className={grosRoot(styles.window)}>
      <div className={styles.overlay}>
        <div className={styles.dialog} data-size="small">
          <LoadingSignal words="Opening your popup" />
        </div>
      </div>
    </div>
  )
}
