'use client'

import {
  ChartNoAxesColumn,
  Check,
  Layers,
  Plug,
  Plus,
  Search
} from 'lucide-react'
import type { Route } from 'next'
import dynamic from 'next/dynamic'
import { useSearchParams } from 'next/navigation'
import {
  useCallback,
  useEffect,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactNode
} from 'react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { FlowRange } from '@/lib/providers/klaviyo/flow-totals'
import { cn } from '@/lib/utils'
import { rememberList } from './back-to-list'
import type { FlowType } from './flow-types'
import styles from './journey.module.css'
import { ranges } from './live'
import type { PartKey } from './map'
import type { TemplatesModal } from './templates-modal'

/**
 * FLOW-ONE-001: what the owner chose on Flows is in its address, so coming
 * back from a flow finds it again. Nothing here waits for Klaviyo but the days.
 * `stage` a group of customers, `type` one kind of flow, `show` the drafts,
 * `find` a search, `numbers` the numbers, `add` the window with templates.
 */
type Changes = Partial<
  Record<
    'stage' | 'type' | 'show' | 'find' | 'numbers' | 'add' | 'days',
    string | null
  >
>

/** This page's address with `changes`; the rest of what is chosen stays. */
function addressWith(now: string, changes: Changes, path = '/journey') {
  const query = new URLSearchParams(now)
  for (const [key, value] of Object.entries(changes))
    if (value) query.set(key, value)
    else query.delete(key)
  const text = query.toString()
  return `${path}${text ? `?${text}` : ''}` as Route
}
const keep = (changes: Changes) => {
  const next = addressWith(window.location.search, changes)
  window.history.replaceState(null, '', next)
  // At once: a click on a flow leaves the search and opens it in one go.
  rememberList(addressWith(new URL(next, 'https://x').search, { add: null }))
}
const openTemplates = (template: string) =>
  window.history.pushState(
    null,
    '',
    addressWith(window.location.search, { add: template })
  )

/** The days the numbers are for. The rest of what is chosen stays. */
export function RangeLinks({
  range,
  path,
  bar = false
}: {
  range: FlowRange
  /** The page it is on; Flows by default. */
  path?: string
  /** In one white bar, on the page itself instead of in a card. */
  bar?: boolean
}) {
  const query = useSearchParams().toString()
  return (
    <nav
      aria-label="Date range"
      className={bar ? styles.days : 'flex flex-wrap gap-[var(--space-2)]'}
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
              : bar
                ? 'text-[var(--ink)]'
                : 'bg-[var(--mist)] text-[var(--ink)]'
          )}
        >
          {days} days
        </Link>
      ))}
    </nav>
  )
}

// The examples are only fetched for an owner who opens them.
const LazyTemplates = dynamic(
  () => import('./templates-modal').then((m) => m.TemplatesModal),
  { ssr: false }
)

/** The row above everything: days, numbers, and the ways on. */
export function FlowsTop({
  range,
  needsSetup,
  templates,
  next,
  notes,
  children
}: {
  /** Null: the flows could not be read, so there are no numbers. */
  range: FlowRange | null
  /** An event the store should send does not reach Klaviyo. */
  needsSetup: boolean
  children?: ReactNode
} & Pick<
  ComponentProps<typeof TemplatesModal>,
  'templates' | 'next' | 'notes'
>) {
  const params = useSearchParams()
  const numbers = params.get('numbers') === 'open'
  const add = params.get('add')
  return (
    <div className={styles.top}>
      <div>
        {range ? (
          <>
            <RangeLinks range={range} bar />
            <button
              type="button"
              aria-label="Numbers"
              title="Numbers"
              aria-expanded={numbers}
              onClick={() => keep({ numbers: numbers ? null : 'open' })}
              className={cn(styles.topButton, styles.numbersIcon)}
            >
              <ChartNoAxesColumn aria-hidden size={20} strokeWidth={2} />
            </button>
          </>
        ) : null}
        {children}
      </div>
      <div>
        <button
          type="button"
          data-main
          onClick={() => openTemplates('all')}
          className={cn(styles.topButton, 'type-label')}
        >
          <Plus aria-hidden size={18} strokeWidth={2} />
          Add new flow
        </button>
        <Link
          href="/journey/design"
          className={cn(styles.topButton, 'type-label')}
        >
          <Layers aria-hidden size={18} strokeWidth={2} />
          Design pack
        </Link>
        <Link
          href="/journey/setup"
          className={cn(styles.topButton, 'type-label')}
        >
          <Plug aria-hidden size={18} strokeWidth={2} />
          Setup
          {needsSetup ? (
            <span className={styles.needs}>
              <span className="sr-only">, needs you</span>
            </span>
          ) : null}
        </Link>
      </div>
      {add ? (
        <LazyTemplates
          chosen={add}
          templates={templates}
          next={next}
          notes={notes}
          choose={(key) => keep({ add: key ?? 'all' })}
          close={() => keep({ add: null })}
        />
      ) : null}
    </div>
  )
}

/** Shown while the numbers icon is on. */
export function WhenNumbers({ children }: { children: ReactNode }) {
  return useSearchParams().get('numbers') === 'open' ? children : null
}

export type MapGroup = {
  key: string
  name: string
  part: PartKey
  /** Who is in it, in full, on hover. */
  who: string
  circle: ReactNode
  /** 4 of 5 built. */
  count: string
  short: boolean
  tiles: (Pick<FlowType, 'name' | 'template' | 'list'> & {
    key: FlowType['key'] | 'popup'
    /** Its sales, or what to do. */
    line: string
    /** A check, a gray check while it is not on, or a plus. */
    mark: 'live' | 'draft' | 'gap'
    spoken: string
    /** Somewhere else to go; otherwise the list, or its template. */
    href: Route | null
  })[]
}

function Face({ tile }: { tile: MapGroup['tiles'][number] }) {
  return (
    <>
      <span>
        <span>{tile.name}</span>
        <span>{tile.line}</span>
      </span>
      <span aria-hidden className={styles.mark} data-mark={tile.mark}>
        {tile.mark === 'gap' ? (
          <Plus size={12} strokeWidth={3.4} />
        ) : (
          <Check size={12} strokeWidth={3.4} />
        )}
      </span>
    </>
  )
}

/** The customer journey: per group its kinds of flow, built and missing. */
export function FlowsMap({ groups }: { groups: MapGroup[] }) {
  const params = useSearchParams()
  const [stage, type] = [params.get('stage'), params.get('type')]
  const count = (part: PartKey) => groups.filter((g) => g.part === part).length
  return (
    <div
      role="group"
      aria-label="Customer journey"
      className={styles.map}
      style={{ '--groups': groups.length } as CSSProperties}
    >
      <div aria-hidden className={styles.line}>
        <span style={{ flex: count('before') - 0.5 }} />
        <span data-part="bought" style={{ flex: count('bought') }} />
        <span style={{ flex: count('leaving') - 0.5 }} />
      </div>
      {groups.map((g) => {
        const open = g.key === stage
        return (
          <div
            key={g.key}
            className={styles.group}
            data-open={open}
            data-part={g.part}
          >
            <button
              type="button"
              aria-pressed={open}
              title={g.who}
              onClick={() =>
                keep({ stage: open ? null : g.key, type: null, find: null })
              }
              className={styles.stage}
            >
              <span className={cn(styles.dot, 'type-body-strong')}>
                {g.circle}
              </span>
              <span className="type-label font-semibold">{g.name}</span>
              <span
                className={cn(
                  'type-caption',
                  g.short ? 'text-[var(--signal-ink)]' : 'text-[var(--stone)]'
                )}
              >
                {g.count}
              </span>
            </button>
            {g.tiles.map((tile) => {
              const face = {
                'aria-label': tile.spoken,
                'data-gap': tile.mark === 'gap',
                className: styles.tile,
                children: <Face tile={tile} />
              }
              if (tile.href)
                return <Link key={tile.key} href={tile.href} {...face} />
              return (
                <button
                  key={tile.key}
                  type="button"
                  aria-pressed={
                    tile.mark === 'gap' ? undefined : tile.key === type
                  }
                  onClick={() => {
                    if (tile.mark === 'gap')
                      return openTemplates(tile.template ?? 'all')
                    keep({
                      type: tile.key,
                      stage: null,
                      find: null,
                      show: tile.list === 'draft' ? 'draft' : null
                    })
                    document
                      .getElementById('flow-list')
                      ?.scrollIntoView?.({ block: 'start' })
                  }}
                  {...face}
                />
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

export type FoundFlow = {
  key: string
  /** The group of customers it is for; null: a flow without a place. */
  stage: string | null
  /** Every word an owner may look for, in lower case. */
  words: string
  row: ReactNode
}
export type ListGroup = {
  key: string
  name: string
  /** Flows for `people`. */
  people: string
  count: string
}

/** Every flow by group: Live or Draft (FLOW-FIND-001), and a search. */
export function FlowsList({
  groups,
  types,
  live,
  drafts,
  noneLive,
  visitors
}: {
  groups: ListGroup[]
  /** The rows of each kind of flow. */
  types: { key: string; name: string; flows: string[] }[]
  live: FoundFlow[]
  drafts: FoundFlow[]
  /** Said when no flow is live. */
  noneLive: string
  /** In place of the flows when Visitors is open: the popups. */
  visitors: ReactNode
}) {
  const params = useSearchParams()
  const [find, draft] = [
    params.get('find') ?? '',
    params.get('show') === 'draft'
  ]
  const stage = groups.find((g) => g.key === params.get('stage'))
  const type = types.find((t) => t.key === params.get('type'))
  const popups = params.get('stage') === 'visitors'
  // A click on the journey clears what was typed before it.
  const from = [find, params.get('stage'), params.get('type')].join('|')
  const [typed, setTyped] = useState({ text: find, from })
  if (typed.from !== from) setTyped({ text: find, from })
  const search = typed.from === from ? typed.text : find
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  // A search looks through every group.
  const matches = (flows: FoundFlow[]) =>
    flows.filter((f) =>
      words.length
        ? words.every((word) => f.words.includes(word))
        : type
          ? type.flows.includes(f.key)
          : !stage || f.stage === stage.key
    )
  const [found, foundDrafts] = [matches(live), matches(drafts)]
  const shown = draft ? foundDrafts : found
  const others = draft ? found : foundDrafts
  const address = addressWith(params.toString(), { add: null })
  useEffect(() => rememberList(address), [address])
  const show = useCallback(
    (next: 'live' | 'draft') =>
      keep({
        show: next === 'draft' ? next : null,
        find: search.trim() || null
      }),
    [search]
  )
  if (popups)
    return (
      <section id="flow-list" className="scroll-mt-[var(--space-4)]">
        {visitors}
      </section>
    )
  const chosen = words.length
    ? 'Found flows'
    : (type?.name ?? (stage ? `Flows for ${stage.people}` : null))
  const single = !words.length && (type || stage)
  const parts = single
    ? [{ key: 'all', name: '', count: '', rows: shown }]
    : [
        ...groups.map((g) => ({
          ...g,
          rows: shown.filter((f) => f.stage === g.key)
        })),
        {
          key: 'other',
          name: 'Other flows',
          count: '',
          rows: shown.filter((f) => !groups.some((g) => g.key === f.stage))
        }
      ].filter((g) => g.rows.length)
  return (
    <section
      id="flow-list"
      aria-labelledby="flow-list-title"
      className="scroll-mt-[var(--space-4)] rounded-[var(--radius-lg)] bg-[var(--white)] p-[var(--space-7)]"
    >
      <div className={styles.listHead}>
        <div className="flex flex-wrap items-center gap-[var(--space-4)]">
          <h2 id="flow-list-title" className="type-title">
            {chosen ?? 'All flows'}
          </h2>
          {chosen ? (
            <button
              type="button"
              onClick={() => {
                setTyped({ text: '', from })
                keep({ stage: null, type: null, find: null })
              }}
              className="gros-tab inline-flex cursor-pointer items-center rounded-[var(--radius-pill)] bg-[var(--mist)] text-[var(--ink)]"
            >
              Show all
            </button>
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
              {key === 'draft'
                ? `Draft ${foundDrafts.length}`
                : `Live ${found.length}`}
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
            onChange={(event) => setTyped({ text: event.target.value, from })}
            onBlur={() => {
              if (search.trim() !== find) keep({ find: search.trim() || null })
            }}
            className="type-body"
          />
        </label>
      </div>
      <div
        role="status"
        className={
          shown.length
            ? 'sr-only'
            : 'mt-[var(--space-5)] flex flex-wrap items-center gap-[var(--space-4)]'
        }
      >
        {shown.length ? (
          words.length ? (
            `${shown.length} found`
          ) : null
        ) : (
          <p className="type-body">
            {words.length
              ? `No ${draft ? 'draft' : 'live'} flow matches “${search.trim()}”`
              : single
                ? `No ${draft ? 'draft' : 'live'} flow here`
                : draft
                  ? 'No draft flows'
                  : noneLive}
          </p>
        )}
        {!shown.length && others.length ? (
          <button
            type="button"
            onClick={() => show(draft ? 'live' : 'draft')}
            className="gros-tab inline-flex cursor-pointer items-center rounded-[var(--radius-pill)] bg-[var(--mist)] text-[var(--ink)]"
          >
            See {others.length} {draft ? 'live' : 'draft'}
          </button>
        ) : null}
      </div>
      {parts.map((g) => (
        <div key={g.key} className="mt-[var(--space-5)]">
          {g.name ? (
            <h3 className="type-body-strong">
              {g.name}{' '}
              <span className="font-medium text-[var(--stone)]">{g.count}</span>
            </h3>
          ) : null}
          <ul
            className={cn(
              'gros-rows flex flex-col',
              g.name && 'mt-[var(--space-3)]'
            )}
          >
            {g.rows.map((flow) => (
              <li key={flow.key}>{flow.row}</li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
