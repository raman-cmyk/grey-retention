'use client'

import { useEffect, useRef, useState } from 'react'
import { Image, MousePointer2, Sparkles, Timer, Type } from 'lucide-react'
import { editPopup } from './edit-action'
import type { PopupContent } from './content'
import {
  optimizationAreas,
  optimizationChanges,
  optimizationLabels,
  type OptimizationArea
} from './optimization-agent'
import styles from './editor.module.css'

export function PopupOptimization({
  id,
  revision,
  content,
  step,
  disabled,
  photos,
  onPreview,
  onChange
}: {
  id: string
  revision: number
  content: PopupContent
  step: string
  disabled: boolean
  photos: string[]
  onPreview: (preview: { content: PopupContent; base: string } | null) => void
  onChange: (content: PopupContent) => void
}) {
  const [areas, setAreas] = useState<OptimizationArea[]>([...optimizationAreas])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [candidate, setCandidate] = useState<{
    content: PopupContent
    base: string
  } | null>(null)
  const [showAlternative, setShowAlternative] = useState(false)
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
  const current = JSON.stringify(content)
  const stale = candidate && candidate.base !== current
  const changes = candidate
    ? optimizationChanges(content, candidate.content)
    : []
  const generate = async () => {
    if (busy || disabled || !areas.length) return
    const base = JSON.stringify(content)
    setBusy(true)
    setError('')
    try {
      const result = await editPopup({
        id,
        expected: revision,
        intent: 'optimize',
        areas,
        step,
        request:
          'Create one alternative using only my selected optimization areas.',
        content
      })
      if (!mounted.current) return
      if (JSON.stringify(latest.current) !== base) {
        setError(
          'Your draft changed. Create an alternative from the latest version.'
        )
        return
      }
      if (result.error || !result.content) {
        setError(result.error ?? 'No alternative was returned. Try again.')
        return
      }
      if (JSON.stringify(result.content) === base) {
        setMessage(result.message ?? 'No changes suggested.')
        return
      }
      const next = { content: result.content, base }
      setCandidate(next)
      setShowAlternative(true)
      onPreview(next)
      setMessage(result.message ?? '')
    } catch {
      if (mounted.current)
        setError('Could not create an alternative. Your draft has not changed.')
    } finally {
      if (mounted.current) setBusy(false)
    }
  }
  const icons = {
    image: Image,
    headline: Type,
    cta: MousePointer2,
    timing: Timer
  }
  const hasAnotherImage = photos.some((url) => url !== content.values.image)
  return (
    <div className={styles.settings}>
      <div>
        <h3>Let AI optimize</h3>
        <p className={styles.hint}>
          Compare a new version before changing your popup.
        </p>
      </div>
      <fieldset
        className={styles.optimizationAreas}
        disabled={disabled || busy}
      >
        <legend className="sr-only">What AI can change</legend>
        {optimizationAreas.map((area) => {
          const Icon = icons[area]
          return (
            <label key={area}>
              <Icon size={18} />
              <span>
                {optimizationLabels[area]}
                {area === 'image' && !hasAnotherImage ? (
                  <small>Add another brand photo for more options</small>
                ) : null}
              </span>
              <input
                type="checkbox"
                checked={areas.includes(area)}
                onChange={(e) =>
                  setAreas((all) =>
                    e.target.checked
                      ? [...all, area]
                      : all.filter((a) => a !== area)
                  )
                }
              />
            </label>
          )
        })}
      </fieldset>
      <button
        type="button"
        className={styles.optimizeButton}
        disabled={disabled || busy || !areas.length}
        onClick={() => void generate()}
      >
        <Sparkles size={16} />
        {busy
          ? 'Creating alternative…'
          : candidate
            ? 'Create another version'
            : 'Create alternative'}
      </button>
      <p className={styles.hint}>
        Uses your AI allowance. Live A/B testing isn’t connected.
      </p>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      {message ? (
        <p role="status" className={styles.hint}>
          {message}
        </p>
      ) : null}
      {candidate ? (
        <div className={styles.candidate}>
          <div
            className={styles.imageTabs}
            role="group"
            aria-label="Compare popup versions"
          >
            <button
              type="button"
              aria-pressed={!showAlternative || !!stale}
              onClick={() => {
                setShowAlternative(false)
                onPreview(null)
              }}
            >
              Current
            </button>
            <button
              type="button"
              disabled={!!stale}
              aria-pressed={showAlternative && !stale}
              onClick={() => {
                setShowAlternative(true)
                onPreview(candidate)
              }}
            >
              Alternative
            </button>
          </div>
          {stale ? (
            <p className={styles.hint}>
              Your draft changed. Create a fresh alternative before applying it.
            </p>
          ) : (
            <>
              <dl className={styles.changeList}>
                {changes.map(([label, before, after]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      {label === 'Picture' ? (
                        <div className={styles.imageComparison}>
                          {[before, after].filter(Boolean).map((url) => (
                            // eslint-disable-next-line @next/next/no-img-element -- real brand photos
                            <img
                              key={url}
                              src={url}
                              alt={
                                url === before
                                  ? 'Current picture'
                                  : 'Alternative picture'
                              }
                            />
                          ))}
                        </div>
                      ) : (
                        <>
                          <span>{before}</span>
                          <strong>{after}</strong>
                        </>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
              <button
                type="button"
                className={styles.optimizeButton}
                disabled={disabled || busy}
                onClick={() => {
                  onChange(candidate.content)
                  onPreview(null)
                  setCandidate(null)
                  setMessage('Applied to your draft. Save when ready.')
                  setShowAlternative(false)
                }}
              >
                Use this version
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}
