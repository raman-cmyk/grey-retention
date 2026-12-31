'use client'

import { useCallback, useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { checkInstall } from './actions'
import { Answer } from './controls'
import { CopyButton } from './copy-button'
import { ReadyFrame, Row } from './ready-frame'
import type { ReadyView } from './ready-model'
import styles from './ready.module.css'
import {
  checkStorePages,
  readyLine,
  type LineAnswer
} from './store-check-actions'

/** How often GROS asks whether the store has loaded the line. */
export const installPollMs = 5000

/** "One line in your store": only when the store does not have it yet. */
export function ReadyLine({
  view,
  live,
  onBack,
  onChecked,
  onSkip
}: {
  view: ReadyView
  live: boolean
  onBack: () => void
  onChecked: () => void
  onSkip: () => void
}) {
  const popupId = view.popup.id
  const router = useRouter()
  const [line, setLine] = useState<LineAnswer>({})
  const [asked, setAsked] = useState(0)
  const [checking, start] = useTransition()
  const [missing, setMissing] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    readyLine()
      .catch(() => ({ error: 'The line could not be made.' }))
      .then((r) => active && setLine(r))
    return () => {
      active = false
    }
  }, [asked])
  const found = useCallback(() => {
    router.refresh()
    onChecked()
  }, [router, onChecked])
  // A live popup tells GROS by itself the first time the store loads it.
  useEffect(() => {
    if (!live) return
    let active = true
    const timer = window.setInterval(async () => {
      const result = await checkInstall(popupId).catch(() => null)
      if (!active || !result?.seen) return
      window.clearInterval(timer)
      found()
    }, installPollMs)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [live, popupId, found])
  const check = () =>
    start(async () => {
      setMissing(null)
      const [pages, seen] = await Promise.all([
        checkStorePages().catch(() => null),
        checkInstall(popupId).catch(() => null)
      ])
      if (pages?.line === 'found' || seen?.seen) found()
      else
        setMissing(
          pages?.line === 'missing'
            ? 'GROS opened your store and the line is not there yet. Save the theme, then check again.'
            : 'GROS could not open your store to look. If you saved the line, carry on.'
        )
    })
  return (
    <ReadyFrame
      title="One line in your store"
      view={view}
      actions={
        <>
          <button type="button" className={styles.quiet} onClick={onBack}>
            Back
          </button>
          <button
            type="button"
            className={styles.go}
            disabled={checking}
            aria-busy={checking}
            onClick={check}
          >
            Check my store
          </button>
        </>
      }
    >
      <div className={styles.top}>
        <h2>{live ? 'Your popup waits for this line' : 'You do this once'}</h2>
      </div>
      {missing ? (
        <ul className={styles.rows}>
          <Row state="note" title="Not found yet" detail={missing}>
            <button type="button" className={styles.fix} onClick={onSkip}>
              Carry on
            </button>
          </Row>
        </ul>
      ) : null}
      {line.error ? (
        <div className={styles.said}>
          <Answer error={line.error} />
          <button
            type="button"
            className={styles.text}
            onClick={() => {
              setLine({})
              setAsked(asked + 1)
            }}
          >
            Try again
          </button>
        </div>
      ) : (
        <>
          <div className={styles.code} aria-busy={!line.snippet}>
            <code>{line.snippet ?? 'Making your line'}</code>
          </div>
          <CopyButton
            text={line.snippet ?? ''}
            label="Copy the line"
            className={styles.text}
          />
          <ol className={styles.steps}>
            {(line.steps ?? []).map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <ul className={styles.rows}>
            <Row
              state="ok"
              title="Or let your Claude do it"
              detail="Copy the request, paste it there"
            >
              <CopyButton
                text={line.forClaude ?? ''}
                label="Copy the request"
                className={styles.fix}
              />
            </Row>
          </ul>
        </>
      )}
    </ReadyFrame>
  )
}
