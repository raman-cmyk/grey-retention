'use client'

import type { Route } from 'next'
import { useMemo, useState, useTransition } from 'react'
import { Button, ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { cn } from '@/lib/utils'
import { chooseStyle } from './actions'
import { Answer } from './controls'
import { PreviewFrame, PreviewThumb } from './preview-frame'
import { StepRail } from './ui-steps'

/**
 * POP-001: Popups in the brand workspace, step 1 of three (Pick a style ·
 * Make it yours · Go live). The brand's own popups first, as a short list
 * with their state and counts, then the styles: each one previewed in the
 * brand's own colours, logo and offer, with one button, Use this style.
 */

export const popupSteps = ['Pick a style', 'Make it yours', 'Go live'] as const

export type PopupRow = {
  id: string
  name: string
  state: string
  style: string
  counts: string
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

export function PopupsScreen({
  popups,
  gallery,
  canEdit,
  missing
}: {
  popups: PopupRow[]
  gallery: GalleryItem[]
  canEdit: boolean
  missing: string[]
}) {
  const [open, setOpen] = useState<string | null>(null)
  const [answer, setAnswer] = useState<{ error?: string; message?: string }>({})
  const [pending, start] = useTransition()
  const [choosing, setChoosing] = useState<string | null>(null)
  const [goal, setGoal] = useState<Goal | 'all'>('all')
  const byGoal = useMemo(
    () => new Map(gallery.map((g) => [g.id, goalsOf(g)] as const)),
    [gallery]
  )
  const count = (id: Goal | 'all') =>
    id === 'all'
      ? gallery.length
      : gallery.filter((g) => byGoal.get(g.id)?.includes(id)).length
  const shown =
    goal === 'all'
      ? gallery
      : gallery.filter((g) => byGoal.get(g.id)?.includes(goal))
  const chips: { id: Goal | 'all'; label: string }[] = [
    { id: 'all', label: 'All' },
    ...goals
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
      <StepRail steps={popupSteps} current={0} />

      <Card>
        <div className="flex flex-wrap items-baseline justify-between gap-[var(--space-3)]">
          <h2 className="type-heading">Your popups</h2>
          {popups.length === 0 ? (
            <p className="type-body text-[var(--stone)]">
              None yet. Pick a style below and GROS makes it in your brand.
            </p>
          ) : null}
        </div>
        {popups.length ? (
          <ul
            aria-label="Your popups"
            className="gros-rows mt-[var(--space-5)] flex flex-col"
          >
            {popups.map((p) => (
              <li
                key={p.id}
                className="gros-row flex flex-wrap items-center rounded-[var(--radius-md)]"
              >
                <div className="gros-row-words flex flex-1 flex-col gap-[var(--space-1)]">
                  <p className="type-body-strong break-words">{p.name}</p>
                  <p className="type-caption break-words text-[var(--stone)]">
                    {[p.state, p.style, p.counts].join(' · ')}
                  </p>
                </div>
                <ButtonLink
                  href={`/popups/${p.id}` as Route}
                  label="Open"
                  kind="outline"
                  size="row"
                />
              </li>
            ))}
          </ul>
        ) : null}
      </Card>

      <Card>
        <div className="flex flex-col gap-[var(--space-1)]">
          <h2 className="type-heading">Pick a style</h2>
          <p className="type-body text-[var(--stone)]">
            Every style is shown in your brand. Choosing one makes a draft you
            can change; nothing is on your website until you publish and install
            it.
          </p>
          {missing.length ? (
            <p className="type-caption text-[var(--stone)]">
              Not in your brand data yet: {missing.join(', ')}. You can add them
              in the next step.
            </p>
          ) : null}
          {!canEdit ? (
            <p className="type-caption text-[var(--stone)]">
              Only the owner or an admin can make popups.
            </p>
          ) : null}
        </div>
        <Answer error={answer.error} message={answer.message} />
        {gallery.length ? (
          <div
            role="group"
            aria-label="Browse by goal"
            className="mt-[var(--space-5)] flex flex-wrap gap-[var(--space-2)]"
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
                {c.label} ({count(c.id)})
              </button>
            ))}
          </div>
        ) : null}
        {gallery.length === 0 ? (
          <p className="type-body mt-[var(--space-4)]">
            No styles are published yet. Check back soon.
          </p>
        ) : shown.length === 0 ? (
          <p className="type-body mt-[var(--space-4)]">
            No styles for this goal yet. Choose All to see every style.
          </p>
        ) : (
          <ul
            className="mt-[var(--space-6)] grid grid-cols-1 gap-x-[var(--space-6)] gap-y-[var(--space-8)] lg:grid-cols-2 xl:grid-cols-3"
            aria-label="Popup styles"
          >
            {shown.map((g) => {
              const opened = open === g.id
              return (
                <li
                  key={g.id}
                  className={cn(
                    'flex flex-col gap-[var(--space-3)]',
                    opened && 'col-span-full'
                  )}
                >
                  {opened ? (
                    <PreviewFrame
                      key={g.id}
                      document={g.preview}
                      code={g.code}
                      title={`${g.title} preview`}
                    />
                  ) : g.coverUrl ? (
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
                  <div className="flex flex-col gap-[var(--space-1)]">
                    <h3 className="type-body-strong">{g.title}</h3>
                    <p className="type-body text-[var(--stone)]">
                      {g.description}
                    </p>
                    {g.missing.length ? (
                      <p className="type-caption text-[var(--stone)]">
                        Needs: {g.missing.join(', ')}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-[var(--space-2)]">
                    {canEdit ? (
                      <Button
                        label={
                          choosing === g.id
                            ? 'Making it yours…'
                            : 'Use this style'
                        }
                        disabled={pending}
                        onClick={() => use(g.id)}
                      />
                    ) : null}
                    <Button
                      kind="quiet"
                      label={opened ? 'Hide preview' : 'Preview'}
                      aria-expanded={opened}
                      onClick={() => setOpen(opened ? null : g.id)}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </>
  )
}
