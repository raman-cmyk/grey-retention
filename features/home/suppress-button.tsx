'use client'

import { useRef, useState, useTransition } from 'react'
import { ArrowUpRight, X } from 'lucide-react'
import { Button } from '@/components/gros/button'
import { count } from '@/features/audiences/insights'
import { suppressUnengaged, type SuppressResult } from './suppress-unengaged'

/**
 * AUD-HOME-002: "Review & suppress" on the Home savings card (owner only).
 * Nothing changes in Klaviyo until the owner confirms in the dialog.
 */
export function SuppressButton({
  people,
  sample,
  saving
}: {
  people: number
  sample: boolean
  /** "$40/month", when the saving can be priced. */
  saving: string | null
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [result, setResult] = useState<SuppressResult | null>(null)
  const [working, start] = useTransition()
  const who = `${count(people)} ${people === 1 ? 'profile' : 'profiles'}`

  const close = () => {
    if (!working) dialog.current?.close()
  }

  if (result?.ok)
    return (
      <p role="status" className="w-full text-sm leading-6 text-[var(--ink)]">
        <strong className="font-semibold text-[var(--forest)]">
          Klaviyo is suppressing {count(result.people)}{' '}
          {result.people === 1 ? 'profile' : 'profiles'}.
        </strong>{' '}
        Your active profile count updates within a day. If auto-downgrade is
        off, pick the lower plan in{' '}
        <a
          href="https://www.klaviyo.com/settings/billing/overview"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-[var(--forest)] underline"
        >
          Klaviyo Billing <ArrowUpRight size={14} aria-hidden />
        </a>
        .
      </p>
    )

  return (
    <>
      <Button
        kind="main"
        size="row"
        label="Review & suppress"
        onClick={() => {
          setResult(null)
          dialog.current?.showModal()
        }}
      />
      <dialog
        ref={dialog}
        aria-labelledby="suppress-title"
        className="m-auto w-[min(92vw,480px)] rounded-[20px] bg-[var(--white)] p-0 text-[var(--ink)] backdrop:bg-black/40"
        onCancel={(event) => {
          event.preventDefault()
          close()
        }}
      >
        <div className="p-6 sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <h2 id="suppress-title" className="text-lg font-semibold">
              Suppress {who}?
            </h2>
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-[var(--stone)] focus-visible:outline-2 focus-visible:outline-[var(--forest)]"
            >
              <X size={20} aria-hidden />
            </button>
          </div>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-[var(--stone)]">
            <li>
              They got 5 or more of your emails in the last 180 days and never
              opened, clicked or ordered.
            </li>
            <li>
              Once suppressed, they get no marketing email from any campaign or
              flow, and they stop counting toward your Klaviyo plan.
            </li>
            <li>
              Their profiles and order history stay. You can unsuppress them in
              Klaviyo later.
            </li>
            {saving ? (
              <li>
                Expected saving: <strong>{saving}</strong> at Klaviyo&apos;s
                Email plan list prices.
              </li>
            ) : null}
          </ul>
          {sample ? (
            <p role="status" className="mt-4 text-sm font-semibold">
              These are sample numbers. Connect live Klaviyo to use this.
            </p>
          ) : null}
          {result && !result.ok ? (
            <p role="alert" className="mt-4 text-sm text-[var(--ink)]">
              {result.message}
            </p>
          ) : null}
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <Button
              kind="outline"
              size="row"
              label="Cancel"
              onClick={close}
              disabled={working}
            />
            <Button
              kind="main"
              size="row"
              label={`Suppress ${who}`}
              aria-busy={working}
              disabled={working || sample}
              onClick={() =>
                start(async () => {
                  const done = await suppressUnengaged({ people })
                  setResult(done)
                  if (done.ok) dialog.current?.close()
                })
              }
            />
          </div>
        </div>
      </dialog>
    </>
  )
}
