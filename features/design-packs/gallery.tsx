'use client'

import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ButtonLink } from '@/components/gros/button'
import {
  EmailThumb,
  HtmlPreview
} from '@/features/admin-email-catalog/email-picture'
import { stealCampaignHref } from '@/features/campaign-workspace/creation'
import type { PackEmail } from './model'

const round =
  'inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-[var(--mist)] disabled:cursor-not-allowed disabled:opacity-30'

/** PACK-001: every email of a pack, from top to bottom; a click opens it larger. */
export function PackGallery({
  emails,
  owner
}: {
  emails: PackEmail[]
  owner: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [at, setAt] = useState<number | null>(null)
  const open = at === null ? null : (emails[at] ?? null)
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [open])
  const move = (step: number) =>
    setAt((now) =>
      now === null ? now : Math.min(emails.length - 1, Math.max(0, now + step))
    )
  return (
    <>
      <ul className="grid grid-cols-2 items-start gap-[var(--space-5)] lg:grid-cols-3">
        {emails.map((email, i) => (
          <li key={email.id} className="min-w-0">
            <button
              type="button"
              onClick={() => setAt(i)}
              aria-label={`Open: ${email.title}`}
              className="block w-full cursor-pointer rounded-[var(--radius-md)] ring-[var(--forest)] hover:ring-2"
            >
              <EmailThumb card={email} eager={i < 6} whole />
            </button>
          </li>
        ))}
      </ul>
      <dialog
        ref={dialog}
        aria-label={open?.title ?? 'Email'}
        onClose={() => setAt(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setAt(null)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') move(-1)
          if (event.key === 'ArrowRight') move(1)
        }}
        className="m-auto h-[90dvh] w-[calc(100%_-_2rem)] max-w-[760px] flex-col overflow-hidden rounded-[var(--radius-lg)] border-0 bg-[var(--white)] p-0 text-[var(--ink)] backdrop:bg-black/40 open:flex"
      >
        {open && at !== null ? (
          <>
            <header className="flex items-center gap-1 px-4 py-3">
              <button
                type="button"
                className={round}
                aria-label="Previous email"
                disabled={at === 0}
                onClick={() => move(-1)}
              >
                <ChevronLeft size={20} aria-hidden />
              </button>
              <button
                type="button"
                className={round}
                aria-label="Next email"
                disabled={at === emails.length - 1}
                onClick={() => move(1)}
              >
                <ChevronRight size={20} aria-hidden />
              </button>
              <p className="type-caption text-[var(--stone)] tabular-nums">
                {at + 1} of {emails.length}
              </p>
              <span className="flex-1" />
              {owner && open.forCampaign ? (
                <ButtonLink
                  href={stealCampaignHref(open.id)}
                  label="Use this design"
                  size="row"
                />
              ) : null}
              <button
                type="button"
                className={round}
                aria-label="Close"
                onClick={() => setAt(null)}
              >
                <X size={20} aria-hidden />
              </button>
            </header>
            <div
              key={open.id}
              className="min-h-0 flex-1 overflow-y-auto bg-[var(--mist)] p-[var(--space-5)]"
            >
              {open.htmlPreview ? (
                <HtmlPreview url={open.htmlPreview} title={open.title} />
              ) : open.thumb ? (
                // eslint-disable-next-line @next/next/no-img-element -- private signed picture, no image optimization required
                <img
                  src={open.thumb}
                  alt={open.title}
                  className="mx-auto block w-full max-w-[600px]"
                />
              ) : (
                <p className="type-body text-[var(--stone)]">
                  This picture could not be shown. Reload the page.
                </p>
              )}
            </div>
          </>
        ) : null}
      </dialog>
    </>
  )
}
