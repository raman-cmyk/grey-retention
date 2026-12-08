'use client'

import type { Route } from 'next'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { useMemo, useState, useTransition } from 'react'
import { Button } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { cn } from '@/lib/utils'
import { chooseStyle } from './actions'
import { Answer } from './controls'
import { PreviewThumb } from './preview-frame'

/**
 * POP-001: Popups in the brand workspace. Two things only: the brand's own
 * popups (a picture, the name, one state word and three numbers; the row
 * opens the editor) and the styles (a picture of each in the brand's own
 * colours and its name, with one button, Use). Choosing a style makes the
 * popup in the brand's look and opens its editor.
 */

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
}

export type GalleryItem = {
  id: string
  title: string
  description: string
  category: string
  tags: string[]
  coverUrl: string | null
  /** The style in this brand's look (a sandboxed preview document). */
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

/** The style a popup was made from, by its title ("Nine-card reveal v2"). */
function styleOf(row: PopupRow, gallery: GalleryItem[]) {
  const title = row.style.replace(/ v\d+$/, '')
  return gallery.find((g) => g.title === title) ?? null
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
  const use = (id: string) => {
    setChoosing(id)
    start(async () => {
      const result = await chooseStyle(id)
      if (result) setAnswer(result)
      setChoosing(null)
    })
  }
  return (
    <>
      {popups.length ? (
        <Card>
          <h2 className="type-heading">Your popups</h2>
          <ul
            aria-label="Your popups"
            className="gros-rows mt-[var(--space-5)] flex flex-col"
          >
            {popups.map((p) => {
              const word = stateWord(p.state)
              const n = rowNumbers(p.counts)
              const picture = p.preview ?? styleOf(p, gallery)?.preview
              return (
                <li key={p.id}>
                  <Link
                    href={`/popups/${p.id}` as Route}
                    className="gros-row flex flex-wrap items-center rounded-[var(--radius-md)] hover:bg-[var(--mist)]"
                  >
                    {picture ? (
                      <PreviewThumb
                        document={picture}
                        title={`${p.name} preview`}
                        height={84}
                        className="w-[126px] shrink-0"
                      />
                    ) : (
                      <span
                        aria-hidden
                        className="h-[84px] w-[126px] shrink-0 rounded-[var(--radius-md)] bg-[var(--mist)]"
                      />
                    )}
                    <span className="gros-row-words flex flex-1 flex-col gap-[var(--space-1)]">
                      <span className="type-body-strong break-words">
                        {p.name}
                      </span>
                      <span
                        title={p.state}
                        className={cn(
                          'type-caption',
                          word === 'Live'
                            ? 'text-[var(--forest)]'
                            : 'text-[var(--stone)]'
                        )}
                      >
                        {word}
                      </span>
                    </span>
                    <span className="flex shrink-0 gap-[var(--space-8)]">
                      <Figure value={n.views} label="views" />
                      <Figure value={n.signups} label="sign-ups" />
                      <Figure value={n.rate} label="rate" />
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </Card>
      ) : null}

      <Card>
        <h2 className="type-heading">Styles</h2>
        <Answer error={answer.error} message={answer.message} />
        {gallery.length >= chipsFrom ? (
          <div
            role="group"
            aria-label="Browse by goal"
            className="mt-[var(--space-4)] flex flex-wrap gap-[var(--space-2)]"
          >
            {chips.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={goal === c.id}
                onClick={() => setGoal(c.id)}
                className={cn(
                  'type-label h-[var(--control-sm)] cursor-pointer rounded-[var(--radius-pill)] px-[var(--space-4)]',
                  goal === c.id
                    ? 'bg-[var(--forest)] text-[var(--white)]'
                    : 'bg-[var(--mist)] text-[var(--ink)]'
                )}
              >
                {c.label}
              </button>
            ))}
          </div>
        ) : null}
        {gallery.length === 0 ? (
          <p className="type-body mt-[var(--space-4)] text-[var(--stone)]">
            No styles yet.
          </p>
        ) : (
          <ul
            className="mt-[var(--space-5)] grid grid-cols-1 gap-x-[var(--space-5)] gap-y-[var(--space-7)] md:grid-cols-2 xl:grid-cols-3"
            aria-label="Popup styles"
          >
            {shown.map((g) => (
              <li key={g.id} className="flex flex-col gap-[var(--space-3)]">
                {g.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- an admin's https cover picture
                  <img
                    src={g.coverUrl}
                    alt=""
                    className="h-[260px] w-full rounded-[var(--radius-md)] bg-[var(--mist)] object-cover"
                  />
                ) : (
                  <PreviewThumb
                    document={g.preview}
                    title={`${g.title} preview`}
                  />
                )}
                <div className="flex items-center justify-between gap-[var(--space-3)]">
                  <h3 className="type-body-strong min-w-0 break-words">
                    {g.title}
                  </h3>
                  {canEdit ? (
                    <Button
                      size="row"
                      label={choosing === g.id ? 'Making it…' : 'Use'}
                      aria-label={`Use this style: ${g.title}`}
                      disabled={pending}
                      onClick={() => use(g.id)}
                    />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}

/** One number of a row with its one-word label under it. */
function Figure({ value, label }: { value: string; label: string }) {
  return (
    <span className="flex min-w-[64px] flex-col items-end">
      <span className="type-body-strong tabular-nums">{value}</span>
      <span className="type-caption text-[var(--stone)]">{label}</span>
    </span>
  )
}
