'use client'
import { useState } from 'react'
import type { PopupContent } from './content'
import { PreviewStage, type PreviewDevice } from './preview-frame'
import { popupFontStyles } from './render'
import { brandFontFamily } from './slots'
import styles from './preview.module.css'

/**
 * The teaser preview draws on the app page itself, not in a frame, so the
 * brand's font faces get a family name of their own: a brand font named
 * like one the app uses (or "system-ui") can never restyle app text.
 */
export const teaserFontPrefix = 'gros-teaser-'

/** The small button on the store page, in its corner and at its real size. */
export function TeaserPreview({
  content,
  device = 'desktop',
  store,
  onOpen
}: {
  content: PopupContent
  device?: PreviewDevice
  store?: string
  onOpen: () => void
}) {
  const [dismissed, setDismissed] = useState(false)
  // The brand's font files, the same faces the popup frame loads.
  const faces = popupFontStyles(content.fontFaces, teaserFontPrefix)
  const { display, values } = content
  return (
    <PreviewStage device={device} store={store}>
      {faces ? <style>{faces}</style> : null}
      {dismissed ? (
        <div className={styles.closed}>
          <button type="button" onClick={() => setDismissed(false)}>
            Show it again
          </button>
        </div>
      ) : display.teaser ? (
        <div
          className={styles.teaser}
          style={{
            [display.teaserPosition === 'bottom_right' ? 'right' : 'left']: 16,
            fontFamily:
              (values.bodyFont &&
                brandFontFamily(`${teaserFontPrefix}${values.bodyFont}`)) ||
              'system-ui, sans-serif'
          }}
        >
          <button
            type="button"
            style={{
              background: values.primary,
              color: values.onPrimary,
              borderRadius: display.teaserShape === 'rectangle' ? 4 : 999
            }}
            onClick={onOpen}
          >
            {values.teaserLabel}
          </button>
          {display.teaserClose ? (
            <button
              type="button"
              data-dismiss
              aria-label="Dismiss teaser preview"
              onClick={() => setDismissed(true)}
            >
              ×
            </button>
          ) : null}
        </div>
      ) : null}
    </PreviewStage>
  )
}
