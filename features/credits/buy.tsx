'use client'

import { X } from 'lucide-react'
import { useActionState, useEffect, useId, useRef, useState } from 'react'
import { Button, buttonClasses } from '@/components/gros/button'
import { useHydrated } from '@/components/ui/use-hydrated'
import { cn } from '@/lib/utils'
import { buyCredits } from './actions'
import { creditPacks, packCredits } from './summary'

/** "Buy credits" and its window: three packs, paid on Stripe's page. */
export function BuyCredits({
  sample,
  usualEmailMicro
}: {
  sample: boolean
  /** What an email usually takes this store; absent until known. */
  usualEmailMicro?: number
}) {
  const [open, setOpen] = useState(false)
  const [pack, setPack] = useState<number>(creditPacks[1])
  const [state, pay, paying] = useActionState(buyCredits, {})
  const hydrated = useHydrated()
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  useEffect(() => {
    const el = dialog.current
    if (open && !el?.open) el?.showModal()
    if (!open && el?.open) el.close()
  }, [open])
  return (
    <>
      <Button
        label="Buy credits"
        disabled={!hydrated}
        onClick={() => setOpen(true)}
      />
      <dialog
        ref={dialog}
        aria-labelledby={title}
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(false)
        }}
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-[560px] flex-col overflow-hidden rounded-[var(--radius-lg)] bg-[var(--white)] p-0 text-[var(--ink)] backdrop:bg-black/45 open:flex"
      >
        <header className="flex shrink-0 items-center justify-between gap-[var(--space-4)] pt-[var(--space-6)] pr-[var(--space-6)] pb-[var(--space-3)] pl-[var(--space-8)]">
          <h2 id={title} className="type-heading">
            Buy credits
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={() => setOpen(false)}
            className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-[var(--radius-pill)] bg-[var(--mist)]"
          >
            <X aria-hidden size={18} />
          </button>
        </header>
        <form action={pay} className="flex min-h-0 flex-col">
          {/* From the choice shown: React resets the radios after an answer. */}
          <input type="hidden" name="amount" value={pack} />
          <div className="flex min-h-0 flex-col gap-[var(--space-5)] overflow-y-auto px-[var(--space-8)] py-[var(--space-3)]">
            <fieldset className="flex flex-col gap-[var(--space-2)]">
              <legend className="sr-only">How many credits</legend>
              {creditPacks.map((dollars) => {
                const credits = packCredits(dollars)
                const emails = usualEmailMicro
                  ? Math.floor((dollars * 1_000_000) / usualEmailMicro)
                  : 0
                return (
                  <label
                    key={dollars}
                    className={cn(
                      'flex min-h-[72px] cursor-pointer items-center gap-[var(--space-4)] rounded-[var(--radius-md)] px-[var(--space-5)]',
                      pack === dollars ? 'bg-[var(--lime)]' : 'bg-[var(--mist)]'
                    )}
                  >
                    <input
                      type="radio"
                      name="pack"
                      value={dollars}
                      checked={pack === dollars}
                      onChange={() => setPack(dollars)}
                      className="size-5 shrink-0 accent-[var(--forest)]"
                    />
                    <span className="flex flex-1 flex-col">
                      <span className="type-body-strong text-lg">
                        {credits.toLocaleString('en-US')} credits
                      </span>
                      {emails ? (
                        <span className="type-caption">
                          About {emails.toLocaleString('en-US')} emails
                        </span>
                      ) : null}
                    </span>
                    <span className="type-body-strong text-lg">${dollars}</span>
                  </label>
                )
              })}
            </fieldset>
            <p className="type-body text-[var(--stone)]">
              {sample
                ? 'Test payment. No money is taken.'
                : 'They never end. You pay by card on Stripe.'}
            </p>
          </div>
          <footer className="flex shrink-0 items-center justify-end gap-[var(--space-4)] px-[var(--space-8)] pt-[var(--space-4)] pb-[var(--space-7)]">
            <p
              role="alert"
              className="type-caption flex-1 text-[var(--signal-ink)]"
            >
              {paying ? '' : state.error}
            </p>
            <button
              type="submit"
              disabled={paying}
              aria-busy={paying}
              className={buttonClasses()}
            >
              Pay ${pack}
            </button>
          </footer>
        </form>
      </dialog>
    </>
  )
}
