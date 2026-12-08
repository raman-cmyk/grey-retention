'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { ArrowUpRight, ChevronDown, Lightbulb, X } from 'lucide-react'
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
  const [expanded, setExpanded] = useState(false)
  const [selected, setSelected] = useState<OfferEvidence | null>(null)
  const leading = inventory?.offers[0]
  const takeaway = report?.breakdown.points.find((p) => p.topic === 'takeaway')
  const patterns =
    report?.breakdown.points.filter(
      (p) => !['offers', 'takeaway'].includes(p.topic)
    ) ?? []
  const shown = expanded ? inventory?.offers : inventory?.offers.slice(0, 3)
  return (
    <div
      aria-label={`Email report for ${name}`}
      className="flex flex-col gap-8"
    >
      <div className="-mx-6 grid gap-6 bg-[var(--mist)] px-6 py-7 lg:grid-cols-[minmax(0,1fr)_minmax(22rem,1fr)] lg:items-center">
        <div>
          <h4 className="max-w-xl text-[1.65rem] leading-tight font-semibold text-[var(--forest)] sm:text-[2rem]">
            {leading ? (
              <>
                <span className="block text-[2.35rem] sm:text-[2.75rem]">
                  {leading.label}
                </span>
                is their most repeated offer
              </>
            ) : loading ? (
              'Reading their offers…'
            ) : inventory ? (
              'Their emails, decoded'
            ) : (
              'Their email strategy'
            )}
          </h4>
          <p className="type-caption mt-3 text-[var(--stone)]">
            {inventory
              ? `Observed in captured emails from the last ${inventory.windowDays} days`
              : report
                ? `Based on ${report.emailsRead} captured emails`
                : 'Offers and patterns from the emails collected so far'}
          </p>
        </div>
        <dl className="grid grid-cols-3 gap-4">
          {[
            {
              label: 'Emails captured',
              value: inventory?.emails ?? report?.emailsRead ?? '—'
            },
            {
              label: 'Distinct offers',
              value: inventory?.offers.length ?? '—'
            },
            {
              label: 'Emails with offers',
              value: inventory?.offerEmails ?? '—'
            }
          ].map((metric) => (
            <div key={metric.label} className="min-w-0">
              <dd className="text-[2rem] leading-none font-semibold text-[var(--ink)] tabular-nums sm:text-[2.5rem]">
                {metric.value}
              </dd>
              <dt className="type-caption mt-2 text-[var(--stone)]">
                {metric.label}
              </dt>
            </div>
          ))}
        </dl>
      </div>

      <div className="grid gap-9 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <section aria-label={`Offers sent by ${name}`}>
          <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="text-xl font-semibold">Offers they’ve sent</h4>
            <span className="type-caption text-[var(--stone)]">
              {inventory
                ? `${inventory.offers.length} distinct ${inventory.offers.length === 1 ? 'offer' : 'offers'}`
                : 'Captured email evidence'}
            </span>
          </div>
          {loading ? (
            <p
              role="status"
              className="type-body min-h-36 py-5 text-[var(--stone)]"
            >
              Reading offers from the captured emails…
            </p>
          ) : !inventory ? (
            <p className="type-body py-4 text-[var(--stone)]">
              The offer list could not be read. Refresh the page to try again.
            </p>
          ) : !inventory.offers.length ? (
            <p className="type-body py-4 text-[var(--stone)]">
              No explicit offers were found in the available subjects, text or
              image descriptions.
            </p>
          ) : (
            <>
              <div className="divide-y divide-[var(--line)]">
                {shown?.map((offer) => (
                  <OfferRow
                    key={offer.key}
                    offer={offer}
                    total={inventory.emails}
                    timezone={timezone}
                    open={(source) => setSelected({ ...source })}
                  />
                ))}
              </div>
              {inventory.offers.length > 3 ? (
                <button
                  type="button"
                  onClick={() => setExpanded((value) => !value)}
                  className="type-body-strong mt-3 inline-flex min-h-11 items-center gap-2 text-[var(--forest)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4"
                >
                  {expanded
                    ? 'Show fewer offers'
                    : `Show all ${inventory.offers.length} offers`}
                  <ChevronDown
                    size={16}
                    className={expanded ? 'rotate-180' : ''}
                    aria-hidden
                  />
                </button>
              ) : null}
              <p className="type-caption mt-4 text-[var(--stone)]">
                One email can mention multiple offers.
              </p>
              {inventory.subjectOnly ? (
                <p className="type-caption mt-2 text-[var(--stone)]">
                  {inventory.subjectOnly}{' '}
                  {inventory.subjectOnly === 1 ? 'email has' : 'emails have'} no
                  readable body; further offers may be missing.
                </p>
              ) : null}
              {inventory.capped ? (
                <p className="type-caption mt-2 text-[var(--stone)]">
                  Based on the latest 500 captured emails.
                </p>
              ) : null}
            </>
          )}
        </section>

        <div className="flex flex-col gap-7 lg:border-l lg:border-[var(--line)] lg:pl-8">
          <section aria-label="Sending patterns">
            <h4 className="mb-2 text-xl font-semibold">How they’re sending</h4>
            <p className="type-caption mb-5 text-[var(--stone)]">
              Refreshes automatically every {reportRefreshDays} days.
            </p>
            {patterns.length ? (
              <dl className="grid gap-x-6 gap-y-6 sm:grid-cols-2">
                {patterns.map((point) => (
                  <div key={point.topic} className="min-w-0">
                    <dt className="type-body-strong mb-2">
                      {topicNames[point.topic]}
                    </dt>
                    <dd className="type-caption leading-relaxed text-[var(--stone)]">
                      {point.text}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="type-body text-[var(--stone)]">
                Their first report will appear automatically from captured
                emails.
              </p>
            )}
          </section>
          {takeaway ? (
            <aside
              className="border-l-[3px] border-[var(--forest)] py-1 pl-5"
              aria-label="An idea to test"
            >
              <h4 className="type-body-strong mb-2 flex items-center gap-2 text-[var(--forest)]">
                <Lightbulb size={18} aria-hidden />
                An idea to test
              </h4>
              <p className="type-body leading-relaxed">{takeaway.text}</p>
            </aside>
          ) : null}
        </div>
      </div>
      <OfferSourceDialog
        domain={domain}
        selected={selected}
        timezone={timezone}
        close={() => setSelected(null)}
      />
    </div>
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
    <details className="group py-4 first:pt-0">
      <summary className="cursor-pointer list-none focus-visible:outline-2 focus-visible:outline-offset-4 [&::-webkit-details-marker]:hidden">
        <div className="flex min-h-11 items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[1.15rem] leading-snug font-semibold text-[var(--forest)]">
              {offer.label}
            </p>
            {offer.code || offer.condition ? (
              <p className="type-caption mt-1 text-[var(--stone)]">
                {[offer.condition, offer.code ? `Code ${offer.code}` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ) : null}
          </div>
          <span className="type-caption flex shrink-0 items-center gap-3 text-[var(--stone)]">
            <span className="text-right">
              <strong className="block text-base font-semibold text-[var(--ink)] tabular-nums">
                {offer.emails}
              </strong>
              {offer.emails === 1 ? 'email' : 'emails'}
            </span>
            <ChevronDown
              size={17}
              aria-hidden
              className="group-open:rotate-180"
            />
          </span>
        </div>
        <div aria-hidden className="my-2 h-1 overflow-hidden bg-[var(--mist)]">
          <div
            className="h-full bg-[var(--forest)]"
            style={{ width: `${total ? (offer.emails / total) * 100 : 0}%` }}
          />
        </div>
        <p className="type-caption text-[var(--stone)]">
          {date(offer.firstSeen, timezone)}
          {offer.firstSeen !== offer.lastSeen
            ? ` – ${date(offer.lastSeen, timezone)}`
            : ''}
          <span className="ml-3 text-[var(--forest)]">View emails</span>
        </p>
      </summary>
      <ul
        aria-label={`Emails mentioning ${offer.label}${offer.code ? ` with code ${offer.code}` : ''}`}
        className="mt-4 max-h-80 space-y-4 overflow-y-auto pr-2"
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
