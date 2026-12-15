'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/gros/button'
import { checkOtherPopups } from './conflict-actions'
import type { PopupConflictReport } from './conflicts'
import styles from './ready.module.css'

export function ConflictCheck({
  id,
  onReview
}: {
  id: string
  onReview: (key: string | null) => void
}) {
  const [attempt, setAttempt] = useState(0)
  const [report, setReport] = useState<PopupConflictReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(true)
  const [reviewed, setReviewed] = useState(false)
  useEffect(() => {
    let active = true
    onReview(null)
    const timer = window.setTimeout(() => {
      active = false
      setPending(false)
      setError('The check took too long. Try again.')
    }, 10_000)
    void checkOtherPopups(id)
      .then((result) => {
        if (!active) return
        window.clearTimeout(timer)
        setPending(false)
        if ('error' in result) setError(result.error)
        else {
          setReport(result.report)
          if (!result.report.needsReview) onReview(result.report.reviewKey)
        }
      })
      .catch(() => {
        if (!active) return
        window.clearTimeout(timer)
        setPending(false)
        setError('Other popups could not be checked. Try again.')
      })
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [id, attempt, onReview])
  return (
    <section aria-label="Other popups" className={styles.note}>
      <h2>Other popups</h2>
      <div aria-live="polite">
        {pending ? <p>Checking Klaviyo and your website…</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        {report ? (
          <>
            {report.forms.length ? (
              <>
                <p>
                  Live Klaviyo forms:{' '}
                  {report.forms.map((f) => f.name).join(', ')}. These may
                  include embedded forms.
                </p>
                <a
                  href="https://www.klaviyo.com/forms"
                  target="_blank"
                  rel="noreferrer"
                >
                  Review in Klaviyo
                </a>
              </>
            ) : !report.issues.some((issue) => issue.startsWith('Klaviyo')) ? (
              <p>No other live Klaviyo forms found.</p>
            ) : null}
            {report.providers.length ? (
              <p>
                Provider scripts found: {report.providers.join(', ')}. A script
                alone does not confirm a popup is active.
              </p>
            ) : !report.issues.some((issue) =>
                /homepage|website/.test(issue)
              ) ? (
              <p>No known popup-provider scripts found on the homepage.</p>
            ) : null}
            {report.issues.map((issue) => (
              <p key={issue}>{issue}</p>
            ))}
            <p>
              Check the store in a private window too. Delayed, targeted, custom
              and tag-manager popups can be missed.
            </p>
            {report.needsReview ? (
              <label>
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(event) => {
                    setReviewed(event.target.checked)
                    onReview(event.target.checked ? report.reviewKey : null)
                  }}
                />{' '}
                I checked for overlapping popups on my store
              </label>
            ) : null}
          </>
        ) : null}
      </div>
      {!pending ? (
        <Button
          kind="quiet"
          size="row"
          label="Check again"
          onClick={() => {
            onReview(null)
            setPending(true)
            setReviewed(false)
            setReport(null)
            setError(null)
            setAttempt((n) => n + 1)
          }}
        />
      ) : null}
    </section>
  )
}
