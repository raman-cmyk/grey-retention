'use client'

import type { Route } from 'next'
import { MousePointerClick } from 'lucide-react'
import { useState, useTransition } from 'react'
import { Button, ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { ListRow, RowList } from '@/components/gros/list-row'
import { chooseStyle } from './actions'
import { Answer } from './controls'
import { PreviewFrame, PreviewThumb } from './preview-frame'

/**
 * POP-001: Popups in the brand workspace. The brand's own popups first
 * (with their real state and counts), then the style gallery: each
 * published style previewed in the brand's own colours, logo and offer,
 * with Use this style.
 */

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
      <Card>
        <h2 className="type-title">Your popups</h2>
        {popups.length === 0 ? (
          <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
            None yet. Pick a style below and GROS makes it in your brand: your
            logo, colours, fonts, photos and approved offer.
          </p>
        ) : (
          <div className="mt-[var(--space-5)]">
            <RowList label="Your popups">
              {popups.map((p) => (
                <ListRow
                  key={p.id}
                  wrap
                  thumbnail={
                    <span
                      aria-hidden
                      className="gros-thumb flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--mist)] text-[var(--stone)]"
                    >
                      <MousePointerClick size={18} />
                    </span>
                  }
                  title={p.name}
                  details={[p.state, p.style, p.counts]}
                  end={
                    <ButtonLink
                      href={`/popups/${p.id}` as Route}
                      label="Open"
                      kind="outline"
                      size="row"
                    />
                  }
                />
              ))}
            </RowList>
          </div>
        )}
      </Card>

      <Card>
        <h2 className="type-title">Styles</h2>
        <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
          Shown in your brand. Choosing one saves a draft you can edit; nothing
          appears on your website until you publish and install it.
        </p>
        {missing.length ? (
          <p className="type-body mt-[var(--space-2)]">
            Not found in your brand data yet: {missing.join(', ')}. You can add
            them in the popup after choosing a style.
          </p>
        ) : null}
        <Answer error={answer.error} message={answer.message} />
        {gallery.length === 0 ? (
          <p className="type-body mt-[var(--space-4)]">
            No styles are published yet. Check back soon.
          </p>
        ) : (
          <ul
            className="mt-[var(--space-5)] grid grid-cols-1 gap-[var(--space-6)] lg:grid-cols-2 xl:grid-cols-3"
            aria-label="Popup styles"
          >
            {gallery.map((g) => (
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
                <h3 className="type-heading">{g.title}</h3>
                <p className="type-body text-[var(--stone)]">{g.description}</p>
                <p className="type-caption text-[var(--stone)]">
                  {[g.category, ...g.tags].join(' · ')}
                </p>
                <div className="flex flex-wrap gap-[var(--space-2)]">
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
                    kind="outline"
                    label={open === g.id ? 'Hide preview' : 'Preview'}
                    aria-expanded={open === g.id}
                    onClick={() => setOpen(open === g.id ? null : g.id)}
                  />
                </div>
                {!canEdit ? (
                  <p className="type-caption text-[var(--stone)]">
                    Only the owner or an admin can make popups.
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {open ? (
          <div className="mt-[var(--space-6)]">
            <PreviewFrame
              key={open}
              document={gallery.find((g) => g.id === open)!.preview}
              code={gallery.find((g) => g.id === open)!.code}
              title={`${gallery.find((g) => g.id === open)!.title} preview`}
            />
          </div>
        ) : null}
      </Card>
    </>
  )
}
