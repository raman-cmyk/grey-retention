'use client'

import type { Route } from 'next'
import { useState, type SyntheticEvent } from 'react'
import { buttonClasses } from '@/components/gros/button'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { Modal } from '@/components/ui/modal'
import { cn } from '@/lib/utils'

/**
 * "Fix it right here" (ONB-203): when one missing thing stops the owner, a
 * dialog over the same screen says what and offers one to three ways on,
 * the best one first. The screen behind it keeps every choice.
 */
type Answer = { error?: string; message?: string }
export type FixOption = {
  key: string
  title: string
  detail?: string
  /** A small picture of the choice (a product's photo). */
  picture?: { src: string; alt: string }
  /** The button's words. */
  label: string
} & (
  | { href: Route }
  /** Does it here; an error, or what was done, shows under the options. */
  | { onChoose: () => void | Promise<void | Answer> }
)

const stop = (event: SyntheticEvent) => event.stopPropagation()

export function FixHere({
  open,
  title,
  reason,
  options,
  saved,
  onClose
}: {
  open: boolean
  title: string
  reason: string
  options: readonly FixOption[]
  /**
   * What is saved, in words ("Your campaign is saved"). Only when it really
   * is: without it links open in a new tab, so nothing on this one is lost.
   */
  saved?: string | null
  onClose: () => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [answer, setAnswer] = useState<Answer>({})
  async function choose(option: Extract<FixOption, { onChoose: unknown }>) {
    if (busy) return
    setBusy(option.key)
    setAnswer({})
    try {
      setAnswer((await option.onChoose()) ?? {})
    } catch {
      setAnswer({ error: 'That did not work just now. Try again' })
    } finally {
      setBusy(null)
    }
  }
  return (
    // The shared dialog, in the GROS look: its colours, corners and title.
    <div
      // React passes a dialog's own cancel and close up to a dialog around
      // it (the campaign planner), which would close and drop the choices.
      {...{ onCancel: stop, onClose: stop }}
      className="contents [--focus:var(--forest)] [--radius-panel:var(--radius-xl)] [--surface-raised:var(--white)] [--text-muted:var(--stone)] [--text:var(--ink)] [&_footer]:border-0 [&_footer]:pt-0 [&_footer_button]:-ml-4 [&_footer_button]:min-h-11 [&_h2]:text-[28px] [&_h2]:font-medium [&_h2]:tracking-[-0.02em] [&_header]:border-0 [&_header]:pt-7 [&_header_button]:size-11 [&_header_p]:text-[17px] [&>dialog]:border-0"
    >
      <Modal
        open={open}
        title={title}
        subtitle={reason}
        cancelLabel="Not now"
        onClose={() => {
          setAnswer({})
          onClose()
        }}
        footer={
          saved ? (
            <span className="type-label text-[var(--stone)]">{saved}</span>
          ) : null
        }
      >
        <ul className="flex flex-col gap-[var(--space-3)]">
          {options.slice(0, 3).map((option, i) => {
            const buttonClass = cn(
              buttonClasses('main', 'row'),
              i > 0 && 'bg-[var(--white)] text-[var(--ink)]'
            )
            return (
              <li
                key={option.key}
                className={cn(
                  'flex flex-wrap items-center justify-between gap-x-[var(--space-5)] gap-y-[var(--space-3)] rounded-[var(--radius-md)] p-[var(--space-4)]',
                  i === 0 ? 'bg-[var(--lime-soft)]' : 'bg-[var(--mist)]'
                )}
              >
                <div className="flex min-w-0 flex-[1_1_220px] items-center gap-[var(--space-4)]">
                  {option.picture ? (
                    // eslint-disable-next-line @next/next/no-img-element -- the store's own picture, shown as saved
                    <img
                      src={option.picture.src}
                      alt={option.picture.alt}
                      referrerPolicy="no-referrer"
                      className="size-[72px] shrink-0 rounded-[var(--radius-sm)] bg-[var(--white)] object-contain"
                    />
                  ) : null}
                  <div className="flex min-w-0 flex-col gap-[var(--space-1)]">
                    <span className="type-body-strong break-words">
                      {option.title}
                    </span>
                    {option.detail ? (
                      <span
                        className={cn(
                          'type-label',
                          i === 0
                            ? 'text-[var(--ink-soft)]'
                            : 'text-[var(--stone)]'
                        )}
                      >
                        {option.detail}
                      </span>
                    ) : null}
                  </div>
                </div>
                {'href' in option ? (
                  <Link
                    href={option.href}
                    className={buttonClass}
                    {...(saved ? {} : { target: '_blank', rel: 'noreferrer' })}
                  >
                    {option.label}
                    {saved ? null : (
                      <span className="sr-only"> (opens a new tab)</span>
                    )}
                  </Link>
                ) : (
                  <span className="flex flex-col items-start gap-[var(--space-1)] sm:items-end">
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={busy !== null}
                      onClick={() => void choose(option)}
                    >
                      {option.label}
                    </button>
                    {busy === option.key ? (
                      <span
                        role="status"
                        className="type-caption text-[var(--ink-soft)]"
                      >
                        Working…
                      </span>
                    ) : null}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
        <p
          aria-live="polite"
          className={cn(
            'type-label mt-[var(--space-3)] empty:hidden',
            answer.error ? 'text-[var(--signal-ink)]' : 'text-[var(--ink)]'
          )}
        >
          {answer.error ?? answer.message ?? ''}
        </p>
      </Modal>
    </div>
  )
}
