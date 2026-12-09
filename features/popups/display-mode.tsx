'use client'

import { useEffect, useRef, useState } from 'react'
import { Sparkles, SlidersHorizontal } from 'lucide-react'
import { editPopup } from './edit-action'
import type { PopupContent } from './content'
import styles from './editor.module.css'

export function DisplayMode({
  content,
  change,
  readOnly,
  id,
  revision
}: {
  content: PopupContent
  change: (next: PopupContent) => void
  readOnly: boolean
  id: string
  revision: number
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)
  const latest = useRef(content)
  const mounted = useRef(true)
  useEffect(() => {
    latest.current = content
  }, [content])
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const mode = content.display.mode ?? 'manual'
  const optimize = async () => {
    if (busy || readOnly) return
    const before = JSON.stringify(content)
    setBusy(true)
    setMessage('')
    setError(false)
    try {
      const result = await editPopup({
        id,
        expected: revision,
        intent: 'display',
        step: 'signup',
        request: 'Recommend timing and frequency for this popup.',
        content
      })
      if (!mounted.current) return
      if (JSON.stringify(latest.current) !== before) {
        setError(true)
        setMessage(
          'Your draft changed. Optimize again to use the latest settings.'
        )
      } else if (result.error || !result.content) {
        setError(true)
        setMessage(
          result.error ??
            'No recommendation was returned. Your settings have not changed.'
        )
      } else {
        change({
          ...content,
          display: { ...result.content.display, mode: 'ai' }
        })
        setMessage(result.message ?? 'Display settings updated in your draft.')
      }
    } catch {
      if (mounted.current) {
        setError(true)
        setMessage(
          'Could not optimize display. Your settings have not changed.'
        )
      }
    } finally {
      if (mounted.current) setBusy(false)
    }
  }
  const d = content.display
  return (
    <>
      <fieldset className={styles.modeOptions} disabled={readOnly || busy}>
        <legend className="sr-only">Display control</legend>
        {(
          [
            [
              'ai',
              'Let AI optimize',
              'Choose timing and frequency for my brand.',
              Sparkles
            ],
            [
              'manual',
              'Manual control',
              'Set exactly when and how often it appears.',
              SlidersHorizontal
            ]
          ] as const
        ).map(([value, label, help, Icon]) => (
          <label
            key={value}
            className={styles.modeOption}
            data-selected={mode === value}
          >
            <Icon size={19} aria-hidden="true" />
            <span>
              <strong>{label}</strong>
              <small>{help}</small>
            </span>
            <input
              type="radio"
              name="popup-display-mode"
              value={value}
              checked={mode === value}
              onChange={() => {
                setMessage('')
                change({ ...content, display: { ...d, mode: value } })
              }}
            />
          </label>
        ))}
      </fieldset>
      {mode === 'ai' ? (
        <div className={styles.aiSettings}>
          <p className={styles.hint}>
            AI recommends fixed settings using your brand context. Save and
            publish to apply them.
          </p>
          <dl className={styles.ruleSummary}>
            <div>
              <dt>Opens after</dt>
              <dd>{d.delaySeconds} seconds</dd>
            </div>
            <div>
              <dt>After closing</dt>
              <dd>
                {d.dismissDays === 0 ? 'No wait' : `Wait ${d.dismissDays} days`}
              </dd>
            </div>
            <div>
              <dt>After signup</dt>
              <dd>Hide for {d.submitDays} days</dd>
            </div>
          </dl>
          <button
            type="button"
            className={styles.optimizeButton}
            onClick={() => void optimize()}
            disabled={readOnly || busy}
          >
            <Sparkles size={15} />
            {busy ? 'Optimizing display…' : 'Optimize display'}
          </button>
          <span className={styles.hint}>Uses your AI allowance</span>
        </div>
      ) : null}
      {message ? (
        <p
          role={error ? 'alert' : 'status'}
          className={error ? styles.error : styles.hint}
        >
          {message}
        </p>
      ) : null}
    </>
  )
}
