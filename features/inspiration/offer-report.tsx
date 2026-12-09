'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { ArrowUpRight, ChevronDown, X } from 'lucide-react'
import type { BrandBreakdown } from './read-model'
import type { OfferEvidence, OfferInventory, ObservedOffer } from './offers'
import { previewOfferEmail } from './actions'
import type { OfferPreviewResult } from './offers-read'
import { reportRefreshDays, topicNames } from './breakdown'

const date = (at: string, timezone: string) =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: timezone
  }).format(new Date(at))

export function OfferReport({
  domain,
  name,
  report,
  inventory,
  timezone,
  loading = false
}: {
  domain: string
  name: string
  report: BrandBreakdown | null
  inventory: OfferInventory | null
  timezone: string
  loading?: boolean
}) {
  const [offersOpen, setOffersOpen] = useState(false)
  const [selected, setSelected] = useState<OfferEvidence | null>(null)
  const leading = inventory?.offers[0]
  const takeaway = report?.breakdown.points.find((p) => p.topic === 'takeaway')
  const patterns =
    report?.breakdown.points.filter(
      (p) => !['offers', 'takeaway'].includes(p.topic)
    ) ?? []
  return (
    <div
      aria-label={`Email report for ${name}`}
      className="flex flex-col gap-4"
    >
      {leading ? (
        <p className="type-body-strong text-[1.125rem]">
          {leading.label} is their most repeated offer
          <span className="type-caption ml-2 font-normal text-[var(--stone)]">
            {leading.emails} of {inventory!.emails} captured emails
          </span>
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <section
          aria-label={`Offers sent by ${name}`}
          className="min-w-0 border-l border-[var(--line)] pl-3"
        >
          <h4 className="type-label">Offers</h4>
          {loading ? (
            <p
              role="status"
              className="type-caption mt-1.5 text-[var(--stone)]"
            >
              Reading captured offers…
            </p>
          ) : !inventory ? (
            <p className="type-caption mt-1.5 text-[var(--stone)]">
              The offer list could not be read. Refresh the page to try again.
            </p>
          ) : !inventory.offers.length ? (
            <p className="type-caption mt-1.5 text-[var(--stone)]">
              No explicit offers found in the captured emails.
            </p>
          ) : (
            <>
              <ul className="type-caption mt-1.5 space-y-1">
                {inventory.offers.slice(0, 2).map((offer) => (
                  <li
                    key={offer.key}
                    className="flex items-baseline justify-between gap-2"
                  >
                    <span className="min-w-0 truncate" title={offer.label}>
                      {offer.label}
                    </span>
                    <span className="shrink-0 text-[var(--stone)] tabular-nums">
                      {offer.emails}×
                    </span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => setOffersOpen(true)}
                aria-haspopup="dialog"
                className="type-caption inline-flex min-h-11 items-center gap-1 text-[var(--forest)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                View all {inventory.offers.length}{' '}
                {inventory.offers.length === 1 ? 'offer' : 'offers'}
                <ArrowUpRight size={14} aria-hidden />
              </button>
            </>
          )}
        </section>
        <section
          aria-label="Sending patterns"
          className="col-span-2 min-w-0 lg:contents"
        >
          <h4 className="sr-only">How they’re sending</h4>
          {patterns.length ? (
            <dl className="grid grid-cols-2 gap-4 lg:contents">
              {patterns.map((point) => (
                <div
                  key={point.topic}
                  className="min-w-0 border-l border-[var(--line)] pl-3"
                >
                  <dt className="type-label">{topicNames[point.topic]}</dt>
                  <dd className="type-caption mt-1.5">{point.text}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="type-caption border-l border-[var(--line)] pl-3 text-[var(--stone)] lg:col-span-4">
              Their first report will appear automatically from captured emails.
            </p>
          )}
        </section>
        {takeaway ? (
          <aside
            className="min-w-0 border-l-2 border-[var(--forest)] pl-3"
            aria-label="An idea to test"
          >
            <h4 className="type-label text-[var(--forest)]">An idea to test</h4>
            <p className="type-caption mt-1.5">{takeaway.text}</p>
          </aside>
        ) : null}
      </div>
      <p className="type-caption text-[var(--stone)]">
        Refreshes automatically every {reportRefreshDays} days.
      </p>
      {inventory ? (
        <OffersDialog
          name={name}
          inventory={inventory}
          timezone={timezone}
          open={offersOpen}
          close={() => {
            setOffersOpen(false)
            setSelected(null)
          }}
          preview={setSelected}
        />
      ) : null}
      <OfferSourceDialog
        domain={domain}
        selected={selected}
        timezone={timezone}
        close={() => setSelected(null)}
      />
    </div>
  )
}

function OffersDialog({
  name,
  inventory,
  timezone,
  open,
  close,
  preview
}: {
  name: string
  inventory: OfferInventory
  timezone: string
  open: boolean
  close: () => void
  preview: (source: OfferEvidence) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const noteId = useId()
  const [sort, setSort] = useState('repeated')
  const offers = [...inventory.offers].sort((a, b) =>
    sort === 'recent'
      ? b.lastSeen.localeCompare(a.lastSeen) || b.emails - a.emails
      : b.emails - a.emails || b.lastSeen.localeCompare(a.lastSeen)
  )
  useEffect(() => {
    const el = dialog.current
    if (open && !el?.open) el?.showModal()
    if (!open && el?.open) el.close()
  }, [open])
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={noteId}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClose={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
      className="m-auto max-h-[85dvh] w-[calc(100%_-_2rem)] max-w-[48rem] flex-col overflow-hidden rounded-[var(--radius-md)] border-0 bg-[var(--white)] p-0 text-[var(--ink)] shadow-xl backdrop:bg-black/40 open:flex"
    >
      <header className="flex shrink-0 items-center justify-between gap-4 px-5 pt-5 sm:px-6">
        <div className="min-w-0">
          <h2 id={titleId} className="type-heading break-words">
            Offers from {name}
          </h2>
          <p className="type-caption mt-1 text-[var(--stone)]">
            {inventory.offers.length}{' '}
            {inventory.offers.length === 1 ? 'offer' : 'offers'} ·{' '}
            {inventory.emails} captured emails · Last {inventory.windowDays}{' '}
            days
          </p>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label="Close offers"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-[var(--mist)] focus-visible:outline-2"
        >
          <X size={20} aria-hidden />
        </button>
      </header>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-5 py-3 sm:px-6">
        <p className="type-caption text-[var(--stone)]">
          Select an offer to see its emails
        </p>
        <label className="type-caption flex items-center gap-2">
          <span className="sr-only">Sort offers</span>
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value)}
            className="min-h-11 max-w-full rounded-lg bg-[var(--mist)] px-3 text-[var(--ink)] focus-visible:outline-2"
          >
            <option value="repeated">Most repeated</option>
            <option value="recent">Most recent</option>
          </select>
        </label>
      </div>
      <div className="type-caption grid shrink-0 grid-cols-[minmax(0,1fr)_3.5rem_3.5rem_1rem] gap-2 border-y border-[var(--line)] bg-[var(--mist)] px-5 py-2 text-[var(--stone)] sm:px-6">
        <span>Offer</span>
        <span className="text-right">Emails</span>
        <span className="text-right">Share</span>
        <span />
      </div>
      <div
        role="region"
        aria-label="All observed offers"
        tabIndex={0}
        className="min-h-0 overflow-y-auto overscroll-contain px-5 focus-visible:outline-2 focus-visible:outline-offset-[-2px] sm:px-6"
      >
        {(open ? offers : []).map((offer) => (
          <OfferRow
            key={offer.key}
            offer={offer}
            total={inventory.emails}
            timezone={timezone}
            open={preview}
          />
        ))}
      </div>
      <footer className="type-caption shrink-0 border-t border-[var(--line)] px-5 py-4 text-[var(--stone)] sm:px-6">
        <p id={noteId}>
          Repetition shows how often they use an offer. Revenue and conversion
          results are unavailable.
        </p>
        <p className="mt-1">
          Share of captured emails; one email can contain multiple offers. Dates
          show when observed.
        </p>
        {inventory.subjectOnly ? (
          <p className="mt-1">
            {inventory.subjectOnly}{' '}
            {inventory.subjectOnly === 1 ? 'email has' : 'emails have'} no
            readable body; further offers may be missing.
          </p>
        ) : null}
        {inventory.capped ? (
          <p className="mt-1">Based on the latest 500 captured emails.</p>
        ) : null}
      </footer>
    </dialog>
  )
}

function OfferRow({
  offer,
  total,
  timezone,
  open
}: {
  offer: ObservedOffer
  total: number
  timezone: string
  open: (source: OfferEvidence) => void
}) {
  return (
    <details className="group border-b border-[var(--line)] last:border-b-0">
      <summary className="cursor-pointer list-none py-3 focus-visible:outline-2 focus-visible:outline-offset-[-2px] [&::-webkit-details-marker]:hidden">
        <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_3.5rem_3.5rem_1rem] items-center gap-2">
          <div className="min-w-0">
            <p className="type-body-strong break-words text-[var(--forest)]">
              {offer.label}
            </p>
            {offer.code || offer.condition ? (
              <p className="type-caption mt-0.5 break-words text-[var(--stone)]">
                {[offer.condition, offer.code ? `Code ${offer.code}` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ) : null}
            <p className="type-caption mt-0.5 text-[var(--stone)]">
              {date(offer.firstSeen, timezone)}
              {offer.firstSeen !== offer.lastSeen
                ? ` – ${date(offer.lastSeen, timezone)}`
                : ''}
            </p>
          </div>
          <strong className="type-body-strong text-right tabular-nums">
            {offer.emails}
          </strong>
          <span className="type-caption text-right text-[var(--stone)] tabular-nums">
            {total ? Math.round((offer.emails / total) * 100) : 0}%
          </span>
          <ChevronDown
            size={16}
            aria-hidden
            className="group-open:rotate-180"
          />
        </div>
      </summary>
      <ul
        aria-label={`Emails mentioning ${offer.label}${offer.code ? ` with code ${offer.code}` : ''}`}
        className="space-y-3 bg-[var(--mist)] px-3 pb-4"
      >
        {offer.sources.map((source) => (
          <li key={source.id}>
            <button
              type="button"
              onClick={() => open(source)}
              className="type-body-strong inline-flex min-h-11 w-full items-center justify-between gap-3 text-left text-[var(--forest)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-4"
            >
              <span>{source.subject}</span>
              <ArrowUpRight size={17} className="shrink-0" aria-hidden />
            </button>
            <p className="type-caption text-[var(--stone)]">
              {date(source.at, timezone)}
            </p>
            <p className="type-caption mt-1 leading-relaxed text-[var(--stone)]">
              “{source.snippet}”
            </p>
          </li>
        ))}
      </ul>
    </details>
  )
}

function OfferSourceDialog({
  domain,
  selected,
  timezone,
  close
}: {
  domain: string
  selected: OfferEvidence | null
  timezone: string
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [loaded, setLoaded] = useState<{
    selected: OfferEvidence
    attempt: number
    result: OfferPreviewResult
  } | null>(null)
  const [retry, setRetry] = useState(0)
  const result =
    loaded?.selected === selected && loaded?.attempt === retry
      ? loaded.result
      : null
  const email = result?.ok ? result.email : null
  const error = result && !result.ok ? result.error : null
  useEffect(() => {
    const el = dialog.current
    if (selected && !el?.open) el?.showModal()
    if (!selected && el?.open) el.close()
  }, [selected])
  useEffect(() => {
    if (!selected) return
    let active = true
    previewOfferEmail({ domain, id: selected.id })
      .then((result) => {
        if (!active) return
        setLoaded({ selected, attempt: retry, result })
      })
      .catch(() => {
        if (active)
          setLoaded({
            selected,
            attempt: retry,
            result: {
              ok: false,
              error: 'The email could not be loaded. Try again.'
            }
          })
      })
    return () => {
      active = false
    }
  }, [domain, selected, retry])
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClose={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
      className="m-auto h-[90dvh] w-[calc(100%_-_2rem)] max-w-[50rem] flex-col overflow-hidden rounded-[var(--radius-md)] border-0 bg-[var(--white)] p-0 text-[var(--ink)] shadow-xl backdrop:bg-black/40 open:flex"
    >
      <header className="flex items-center justify-between gap-4 border-b border-[var(--line)] px-6 py-4">
        <div className="min-w-0">
          <h2 id={titleId} className="type-body-strong break-words">
            {selected?.subject ?? 'Offer source'}
          </h2>
          <p className="type-caption mt-1 text-[var(--stone)]">
            {domain}
            {selected ? ` · ${date(selected.at, timezone)}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label="Close offer email"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-[var(--mist)] focus-visible:outline-2"
        >
          <X size={20} aria-hidden />
        </button>
      </header>
      <div
        className="min-h-0 flex-1 overflow-y-auto bg-[var(--mist)] p-4"
        aria-busy={!!selected && !email && !error}
      >
        {error ? (
          <div className="type-body mx-auto max-w-xl p-6">
            <p role="alert">{error}</p>
            <button
              type="button"
              onClick={() => setRetry((value) => value + 1)}
              className="mt-3 min-h-11 text-[var(--forest)] underline"
            >
              Try again
            </button>
          </div>
        ) : !email ? (
          <p role="status" className="type-body p-6 text-[var(--stone)]">
            Opening the original email…
          </p>
        ) : email.html ? (
          <iframe
            key={email.id}
            title={`Offer email: ${email.subject}`}
            sandbox=""
            referrerPolicy="no-referrer"
            srcDoc={email.html}
            className="mx-auto block h-full min-h-[65dvh] w-[600px] max-w-full border-0 bg-white"
          />
        ) : (
          <div className="mx-auto max-w-[600px] bg-white p-6">
            <p className="type-caption mb-4 text-[var(--stone)]">
              Original design unavailable. Showing the captured text.
            </p>
            <p className="type-body break-words whitespace-pre-wrap">
              {email.text}
            </p>
          </div>
        )}
      </div>
    </dialog>
  )
}
