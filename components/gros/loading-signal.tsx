import { Mark } from './mark'
import styles from './loading-signal.module.css'

/** A small branded pending state; loading never waits for its animation. */
export function LoadingSignal({
  words,
  compact = false
}: {
  words: string
  compact?: boolean
}) {
  return (
    <div
      aria-busy="true"
      className={`${styles.stage} ${compact ? styles.compact : ''}`}
    >
      <svg
        viewBox="0 0 64 72"
        fill="none"
        aria-hidden="true"
        focusable="false"
        className={styles.mark}
      >
        <g transform="translate(12 4)">
          <Mark size={40} decorative />
        </g>
        <rect
          className={styles.track}
          x="8"
          y="60"
          width="48"
          height="2"
          rx="1"
        />
        <rect
          className={styles.signal}
          x="8"
          y="60"
          width="12"
          height="2"
          rx="1"
        />
      </svg>
      <p aria-live="polite" className={`type-caption ${styles.message}`}>
        {words}
      </p>
    </div>
  )
}
