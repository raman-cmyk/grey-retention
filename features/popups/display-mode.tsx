'use client'

import type { PopupContent } from './content'
import styles from './editor.module.css'

/** Automatic starts from saved rules; choosing a mode never invokes a model. */
export function DisplayMode({
  content,
  change,
  readOnly
}: {
  content: PopupContent
  change: (next: PopupContent) => void
  readOnly: boolean
}) {
  const mode = content.display.mode ?? 'ai'
  return (
    <fieldset className={styles.modeOptions} disabled={readOnly}>
      <legend className="sr-only">Display control</legend>
      {(
        [
          ['ai', 'Automatic'],
          ['manual', 'Manual']
        ] as const
      ).map(([value, label]) => (
        <label
          key={value}
          className={styles.modeOption}
          data-selected={mode === value}
        >
          <input
            type="radio"
            name="popup-display-mode"
            value={value}
            checked={mode === value}
            onChange={() =>
              change({
                ...content,
                display: { ...content.display, mode: value }
              })
            }
          />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  )
}
