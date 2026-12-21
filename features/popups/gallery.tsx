'use client'

import type { Route } from 'next'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { Expand, X } from 'lucide-react'
import { Button } from '@/components/gros/button'
import styles from './gallery.module.css'
import { chooseStyle } from './actions'
import { Answer } from './controls'
import { PreviewFrame, PreviewThumb } from './preview-frame'

/** The brand's popups, and library styles previewed with the brand's look. */

export type PopupRow = {
  id: string
  name: string
  /** The state in full words (page-model); the row shows one word of it. */
  state: string
  /** The style and its version: "Nine-card reveal v2". */
  style: string
  /** The counts in words (page-model); the row shows the numbers. */
  counts: string
  /** The popup's own picture, when the page has it. */
  preview?: string
  /** POP-AUTO-103: "Testing now: Headline, 40% done". */
  testing?: string
  /** POP-AUTO-103: "+12% since launch". */
  lift?: string
  /** POP-AUTO-104: what needs the owner now, in one line. */
  alert?: string
}

export type GalleryItem = {
  id: string
  version?: number
  /** "Card game — most sign-ups for discount offers" (POP-AUTO-101). */
  bestFor?: string
  /** GROS's one recommendation for this store. */
  recommended?: boolean
  title: string
  description: string
  category: string
  tags: string[]
  coverUrl: string | null
  /** The style filled with this brand's look (or a sample store). */
  preview: string
  code: string | null
  /** What this style still needs from the brand, in the owner's words. */
  missing: string[]
}

/** The goals an owner browses by; a style can serve more than one. */
export type Goal = 'welcome' | 'game' | 'questions' | 'newsletter' | 'exit'
export const goals: { id: Goal; label: string }[] = [
  { id: 'welcome', label: 'Welcome offer' },
  { id: 'game', label: 'Game' },
  { id: 'questions', label: 'Questions' },
  { id: 'newsletter', label: 'Newsletter' },
  { id: 'exit', label: 'Exit intent' }
]

/** The goals a style serves, from its category and tags. */
export function goalsOf(item: Pick<GalleryItem, 'category' | 'tags'>): Goal[] {
  const out = new Set<Goal>()
  if (item.category.trim().toLowerCase() === 'game') out.add('game')
  if (item.category.trim().toLowerCase() === 'questions') out.add('questions')
  for (const tag of item.tags.map((t) => t.toLowerCase())) {
    if (tag.includes('question') || tag.includes('quiz')) out.add('questions')
    if (tag.includes('welcome')) out.add('welcome')
    if (tag.includes('exit')) out.add('exit')
    if (tag.includes('newsletter')) out.add('newsletter')
  }
  return [...out]
}

/** The goal chips only help once there are many styles. */
export const chipsFrom = 7

export type StateWord = 'Live' | 'Off' | 'Draft' | 'Archived' | 'Waiting'

/** One word for a popup's state, from page-model's full words. */
export function stateWord(state: string): StateWord {
  if (state.startsWith('Live')) return 'Live'
  if (state.startsWith('Waiting')) return 'Waiting'
  if (state.startsWith('Draft')) return 'Draft'
  if (state.startsWith('Archived')) return 'Archived'
  return 'Off'
}

/** The three numbers of a row, from page-model's count words. */
export function rowNumbers(counts: string): {
  views: string
  signups: string
  rate: string
} {
  const m = /^(\S+) views · (\S+) sign-ups · (\S+) converted$/.exec(counts)
  if (!m) return { views: '0', signups: '0', rate: '—' }
  const n = (s: string) => {
    const v = Number(s.replace(/,/g, ''))
    return Number.isFinite(v) ? v.toLocaleString('en-GB') : s
  }
  return { views: n(m[1]!), signups: n(m[2]!), rate: m[3]! }
}

export function PopupsScreen({
  popups,
  gallery,
  canEdit
}: {
  popups: PopupRow[]
  gallery: GalleryItem[]
  canEdit: boolean
}) {
  const [answer, setAnswer] = useState<{ error?: string; message?: string }>({})
  const [pending, start] = useTransition()
  const [choosing, setChoosing] = useState<string | null>(null)
  const [preview, setPreview] = useState<GalleryItem | null>(null)
  const [goal, setGoal] = useState<Goal | 'all'>('all')
  const byGoal = useMemo(
    () => new Map(gallery.map((g) => [g.id, goalsOf(g)] as const)),
    [gallery]
  )
  const shown =
    goal === 'all'
      ? gallery
      : gallery.filter((g) => byGoal.get(g.id)?.includes(goal))
  const chips: { id: Goal | 'all'; label: string }[] = [
    { id: 'all', label: 'All' },
    ...goals.filter((g) =>
      gallery.some((x) => byGoal.get(x.id)?.includes(g.id))
    )
  ]
  const use = (id: string, version?: number) => {
    setChoosing(id)
    start(async () => {
      setAnswer({})
      try {
        const result = await chooseStyle(id, version)
        if (result) setAnswer(result)
      } catch {
        setAnswer({ error: 'Your popup could not be generated. Try again.' })
      } finally {
        setChoosing(null)
      }
    })
  }
  return (
    <div className={styles.gallery}>
      {popups.length ? (
        <section aria-labelledby="your-popups-title">
          <div className={styles.heading}>
            <h2 id="your-popups-title">Your popups</h2>
          </div>
          <ul aria-label="Your popups" className={styles.ownGrid}>
            {popups.map((p) => {
              const n = rowNumbers(p.counts)
              const hasPerformance = [n.views, n.signups].some(
                (value) => Number(value.replace(/,/g, '')) > 0
              )
              return (
                <li key={p.id}>
                  <Link
                    href={`/popups/${p.id}/ready` as Route}
                    className={styles.ownCard}
                  >
                    {p.preview ? (
                      <PreviewThumb
                        document={p.preview}
                        title={`${p.name} preview`}
                        height={300}
                        viewportHeight={900}
                        className={styles.ownPicture}
                      />
                    ) : (
                      <div className="h-[300px] bg-[var(--mist)]" />
                    )}
                    <div className={styles.ownBody}>
                      <div className={styles.name}>
                        <strong>{p.name}</strong>
                        <span className={styles.state} title={p.state}>
                          {stateWord(p.state)}
                        </span>
                      </div>
                      {hasPerformance ? (
                        <div className={styles.stats}>
                          <span>
                            <b>{n.views}</b> views
                          </span>
                          <span>
                            <b>{n.signups}</b> sign-ups
                          </span>
                          <span>
                            <b>{n.rate}</b> sign-up rate
                          </span>
                          {p.lift ? (
                            <span>
                              <b>{p.lift}</b>
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                      {p.alert ? (
                        <p className={styles.alert}>{p.alert}</p>
                      ) : p.testing ? (
                        <p className={styles.testing}>{p.testing}</p>
                      ) : null}
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}
      <section aria-labelledby="popup-library-title">
        <div className={styles.heading}>
          <h2 id="popup-library-title">Popup library</h2>
          {gallery.length >= chipsFrom ? (
            <div
              role="group"
              aria-label="Browse by goal"
              className={styles.filters}
            >
              {chips.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={goal === c.id}
                  onClick={() => setGoal(c.id)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <Answer error={answer.error} message={answer.message} />
        {!gallery.length ? (
          <p className="type-body text-[var(--stone)]">No styles yet.</p>
        ) : (
          <ul className={styles.templateGrid} aria-label="Popup styles">
            {shown.map((g) => (
              <li key={g.id} className={styles.template}>
                <button
                  type="button"
                  className={styles.templatePreview}
                  aria-label={`Preview template: ${g.title}`}
                  onClick={() => setPreview(g)}
                >
                  <PreviewThumb
                    document={g.preview}
                    title={`${g.title} preview`}
                    height={300}
                    viewportHeight={900}
                  />
                  <span>
                    <Expand size={14} />
                    Preview
                  </span>
                </button>
                <div className={styles.templateInfo}>
                  <div>
                    <h3>{g.title}</h3>
                    {g.recommended ? (
                      <p className={styles.recommended}>Recommended for you</p>
                    ) : null}
                    {g.bestFor ? (
                      <p>{g.bestFor}</p>
                    ) : g.category ? (
                      <p>{g.category}</p>
                    ) : null}
                  </div>
                  {canEdit ? (
                    <Button
                      size="row"
                      label={choosing === g.id ? 'Setting up…' : 'Use this'}
                      aria-label={`Use this: ${g.title}`}
                      disabled={pending}
                      onClick={() => use(g.id, g.version)}
                    />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {preview ? (
        <TemplatePreview
          item={preview}
          canEdit={canEdit}
          pending={pending}
          onClose={() => setPreview(null)}
          onUse={() => use(preview.id, preview.version)}
        />
      ) : null}
    </div>
  )
}

function TemplatePreview({
  item,
  canEdit,
  pending,
  onClose,
  onUse
}: {
  item: GalleryItem
  canEdit: boolean
  pending: boolean
  onClose: () => void
  onUse: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog
      ref={dialog}
      className={styles.previewDialog}
      aria-labelledby="popup-template-preview-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!pending) onClose()
      }}
    >
      <div className={styles.previewHead}>
        <h2 id="popup-template-preview-title">{item.title}</h2>
        <div>
          {canEdit ? (
            <Button
              size="row"
              label={pending ? 'Setting up…' : 'Use this'}
              disabled={pending}
              onClick={onUse}
            />
          ) : null}
          <button
            type="button"
            className={styles.close}
            aria-label="Close template preview"
            disabled={pending}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
      </div>
      <div className={styles.previewBody}>
        <PreviewFrame
          document={item.preview}
          title={`${item.title} preview`}
          fit
        />
      </div>
    </dialog>
  )
}
