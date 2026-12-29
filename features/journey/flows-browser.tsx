'use client'

import { Search } from 'lucide-react'
import type { Route } from 'next'
import { useSearchParams } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { FlowRange } from '@/lib/providers/klaviyo/flow-totals'
import { cn } from '@/lib/utils'
import { rememberList } from './back-to-list'
import styles from './journey.module.css'
import { ranges } from './live'

export type FoundFlow = {
  key: string
  /** Every word an owner may look for, in lower case. */
  words: string
  row: ReactNode
}

/** This page's address with `changes`; the rest of what is chosen stays. */
function addressWith(
  now: string,
  changes: Record<string, string | null>,
  path: string = '/journey/live'
) {
  const query = new URLSearchParams(now)
  for (const [key, value] of Object.entries(changes))
    if (value) query.set(key, value)
    else query.delete(key)
  const text = query.toString()
  return `${path}${text ? `?${text}` : ''}` as Route
}

/** The days the numbers are for. Live or Draft and the search stay. */
export function RangeLinks({
  range,
  path
}: {
  range: FlowRange
  /** The page it is on; the list of live flows by default. */
  path?: string
}) {
  const query = useSearchParams().toString()
  return (
    <nav
      aria-label="Date range"
      className="flex flex-wrap gap-[var(--space-2)]"
    >
      {ranges.map((days) => (
        <Link
          key={days}
          href={addressWith(query, { days: String(days) }, path)}
          // A click on each one costs a question Klaviyo allows few of.
          prefetch={false}
          scroll={false}
          aria-current={days === range ? 'true' : undefined}
          className={cn(
            'gros-tab inline-flex items-center rounded-[var(--radius-pill)]',
            days === range
              ? 'bg-[var(--forest)] text-[var(--white)]'
              : 'bg-[var(--mist)] text-[var(--ink)]'
          )}
        >
          {days} days
        </Link>
      ))}
    </nav>
  )
}

/**
 * FLOW-FIND-001: Live or Draft, and a search by name. Both choose from the
 * flows already on the page, so neither waits for Klaviyo. The address keeps
 * them, so coming back from a flow opens the same list.
 */
export function FlowsBrowser({
  caption,
  noneLive,
  live,
  drafts
}: {
  /** What the numbers of the live flows are. */
  caption: string | null
  /** Said when no flow is live. */
  noneLive: string
  live: FoundFlow[]
  drafts: FoundFlow[]
}) {
  const params = useSearchParams()
  const [search, setSearch] = useState(params.get('find') ?? '')
  const draft = params.get('show') === 'draft'
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (flows: FoundFlow[]) =>
    flows.filter((f) => words.every((word) => f.words.includes(word)))
  const all = draft ? drafts : live
  const shown = matches(all)
  const others = matches(draft ? live : drafts).length
  const address = addressWith(params.toString(), {})
  useEffect(() => rememberList(address), [address])
  const keep = (changes: Record<string, string | null>) => {
    const next = addressWith(window.location.search, changes)
    window.history.replaceState(null, '', next)
    // At once: a click on a flow leaves the search and opens it in one go.
    rememberList(next)
  }
  const show = (next: 'live' | 'draft') =>
    keep({
      show: next === 'draft' ? next : null,
      find: search.trim() || null
    })
  const other = draft ? 'live' : 'draft'
  return (
    <>
      <div className={styles.listHead}>
        <div>
          <h1 className="type-number-md">
            {draft ? 'Draft flows' : 'Live flows'}
          </h1>
          {caption && !draft ? (
            <p className="type-caption mt-[var(--space-2)] text-[var(--stone)]">
              {caption}
            </p>
          ) : null}
        </div>
        <div role="group" aria-label="Which flows" className={styles.switch}>
          {(['live', 'draft'] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={(key === 'draft') === draft}
              onClick={() => show(key)}
              className="gros-tab inline-flex items-center"
            >
              {key === 'draft' ? 'Draft' : 'Live'}
            </button>
          ))}
        </div>
        <label className={cn(styles.search, styles.findFlow)}>
          <Search aria-hidden size={20} strokeWidth={2} />
          <input
            type="search"
            aria-label="Search flows"
            placeholder="Search flows"
            maxLength={100}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onBlur={() => keep({ find: search.trim() || null })}
            className="type-body"
          />
        </label>
      </div>
      <div
        role="status"
        className={
          shown.length
            ? 'sr-only'
            : 'mt-[var(--space-6)] flex flex-wrap items-center gap-[var(--space-4)]'
        }
      >
        {shown.length ? (
          words.length ? (
            `${shown.length} found`
          ) : null
        ) : words.length && all.length ? (
          <p className="type-body">
            No {draft ? 'draft' : 'live'} flow matches “{search.trim()}”
          </p>
        ) : (
          <h2 className="type-body">{draft ? 'No draft flows' : noneLive}</h2>
        )}
        {!shown.length && others ? (
          <button
            type="button"
            onClick={() => show(other)}
            className="gros-tab inline-flex cursor-pointer items-center rounded-[var(--radius-pill)] bg-[var(--mist)] text-[var(--ink)]"
          >
            See {others} {other}
          </button>
        ) : null}
      </div>
      {shown.length ? (
        <ul className="gros-rows mt-[var(--space-5)] flex flex-col">
          {shown.map((flow) => (
            <li key={flow.key}>{flow.row}</li>
          ))}
        </ul>
      ) : null}
    </>
  )
}
