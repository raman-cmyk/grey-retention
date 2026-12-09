import { Mark } from './mark'
import styles from './loading-signal.module.css'

/** A server-rendered pending signal: no timers, simulated work or minimum wait. */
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
        viewBox="0 0 600 360"
        fill="none"
        aria-hidden="true"
        focusable="false"
        className={styles.illustration}
      >
        {/* Interrupted registration lines frame the assembly, not the page. */}
        <g className={styles.registration} strokeWidth="1">
          <path d="M184 56h-16v16M416 56h16v16M168 288v16h16M432 288v16h-16" />
          <path d="M294 32h12M300 26v12M294 328h12M300 322v12" />
          <path d="M36 182h12M42 176v12M552 182h12M558 176v12" />
        </g>

        {/* Captured email fragments travel into the central brand. */}
        <g className={styles.tracks} strokeWidth="1.25">
          <path d="M136 122h28l26 26h22M136 240h30l30-30h16" />
          <path d="M402 150h22l28-28h22M402 214h22l28 28h22" />
        </g>
        <g className={styles.signal} strokeWidth="2.5">
          <path pathLength="100" d="M136 122h28l26 26h22" />
          <path pathLength="100" d="M136 240h30l30-30h16" />
          <path pathLength="100" d="M402 150h22l28-28h22" />
          <path pathLength="100" d="M402 214h22l28 28h22" />
        </g>

        <g className={styles.fragments} strokeWidth="1.25">
          <rect x="76" y="96" width="60" height="52" rx="8" />
          <path d="m76 103 30 20 30-20M87 135h22" />
          <rect x="92" y="216" width="44" height="48" rx="7" />
          <path d="M102 228h24M102 236h17M102 248h11" />
          <rect x="474" y="98" width="42" height="48" rx="7" />
          <path d="M484 110h22M484 118h15M484 134h10" />
          <rect x="474" y="216" width="60" height="52" rx="8" />
          <path d="m474 223 30 20 30-20M485 255h22" />
        </g>

        {/* Offset sheets give the wireframe depth without a shadow or glow. */}
        <path
          className={styles.backSheet}
          d="M241 82h150a11 11 0 0 1 11 11v194a11 11 0 0 1-11 11H241a11 11 0 0 1-11-11V93a11 11 0 0 1 11-11Z"
        />
        <path
          className={styles.middleSheet}
          d="M227 68h150a11 11 0 0 1 11 11v194a11 11 0 0 1-11 11H227a11 11 0 0 1-11-11V79a11 11 0 0 1 11-11Z"
        />
        <path
          className={styles.frontSheet}
          d="M223 54h130l21 21v184a11 11 0 0 1-11 11H223a11 11 0 0 1-11-11V65a11 11 0 0 1 11-11Z"
        />
        <path className={styles.fold} d="M353 54v15a6 6 0 0 0 6 6h15" />
        <path className={styles.emailLines} d="M230 85h26M230 95h15" />

        <g transform="translate(249 110) scale(2)">
          <Mark size={44} decorative />
        </g>
        <g className={styles.coreBrackets} strokeWidth="1.5">
          <path d="M246 121v-14h14M326 107h14v14M340 185v14h-14M260 199h-14v-14" />
        </g>
        <path className={styles.emailLines} d="M238 219h108M238 228h80" />
        <rect
          className={styles.emailAction}
          x="238"
          y="242"
          width="52"
          height="9"
          rx="4.5"
        />
        <path className={styles.emailLines} d="M302 246.5h44" />

        <g className={styles.scan}>
          <path className={styles.scanLine} d="M194 57h198" />
          <path className={styles.scanHead} d="m194 57 6-4v8ZM392 57l-6-4v8Z" />
        </g>
      </svg>
      <p aria-live="polite" className={`type-caption ${styles.message}`}>
        {words}
      </p>
    </div>
  )
}
