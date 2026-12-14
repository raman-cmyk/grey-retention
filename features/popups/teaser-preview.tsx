'use client'
import { useState } from 'react'
import { X, RotateCcw } from 'lucide-react'
import type { PopupContent } from './content'
import { popupFontStyles } from './render'
import { brandFontFamily } from './slots'
import styles from './editor.module.css'

/**
 * The teaser preview draws on the app page itself, not in a frame, so the
 * brand's font faces get a family name of their own: a brand font named
 * like one the app uses (or "system-ui") can never restyle app text.
 */
export const teaserFontPrefix = 'gros-teaser-'

export function TeaserPreview({
  content,
  onOpen
}: {
  content: PopupContent
  onOpen: () => void
}) {
  const [device, setDevice] = useState('desktop')
  const [dismissed, setDismissed] = useState(false)
  // The brand's font files, the same faces the popup frame loads.
  const faces = popupFontStyles(content.fontFaces, teaserFontPrefix)
  return (
    <div>
      {faces ? <style>{faces}</style> : null}
      <div
        className={styles.teaserToolbar}
        role="group"
        aria-label="Preview size"
      >
        {['desktop', 'mobile'].map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={d === device}
            onClick={() => setDevice(d)}
          >
            {d === 'desktop' ? 'Desktop' : 'Mobile'}
          </button>
        ))}
        {dismissed ? (
          <button type="button" onClick={() => setDismissed(false)}>
            <RotateCcw size={13} />
            Replay teaser
          </button>
        ) : null}
      </div>
      <div
        className={styles.teaserCanvas}
        style={{
          width: device === 'mobile' ? 375 : '100%',
          maxWidth: '100%',
          margin: '0 auto'
        }}
      >
        <div className={styles.siteSkeleton} aria-hidden="true">
          <span />
          <div />
          <span />
          <span />
        </div>
        {content.display.teaser && !dismissed ? (
          <div
            className={styles.teaser}
            style={{
              [content.display.teaserPosition === 'bottom_right'
                ? 'right'
                : 'left']: 24,
              background: content.values.primary,
              color: content.values.onPrimary,
              borderRadius:
                content.display.teaserShape === 'rectangle' ? 4 : 999,
              fontFamily:
                (content.values.bodyFont &&
                  brandFontFamily(
                    `${teaserFontPrefix}${content.values.bodyFont}`
                  )) ||
                'inherit'
            }}
          >
            <button type="button" onClick={onOpen}>
              {content.values.teaserLabel}
            </button>
            {content.display.teaserClose ? (
              <button
                type="button"
                aria-label="Dismiss teaser preview"
                onClick={() => setDismissed(true)}
              >
                <X size={15} />
              </button>
            ) : null}
          </div>
        ) : (
          <div className={styles.teaserOff}>
            {dismissed
              ? 'Teaser dismissed'
              : 'Teaser is off. Enable it in Settings.'}
          </div>
        )}
      </div>
    </div>
  )
}
