'use client'

import type { Route } from 'next'
import { Search } from 'lucide-react'
import {
  createContext,
  Suspense,
  use,
  useEffect,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { NavigationLink as Link } from './navigation-link'

/**
 * ADM-MENU-001: what the admin sidebar knows about the platform: how much
 * waits for an answer, and every store to jump to. The admin layout starts
 * the read without waiting for it, so no page opens later because of it. A
 * part that could not be read is `null` and shows nothing.
 */
export type AdminNavData = {
  /** Open support questions. */
  support: number | null
  /** Website messages not answered yet. */
  'new-clients': number | null
  stores: { id: string; name: string }[] | null
}
export type AdminNavCountKey = 'support' | 'new-clients'

const Data = createContext<Promise<AdminNavData> | null>(null)

export function AdminNavProvider({
  data,
  children
}: {
  data: Promise<AdminNavData>
  children: ReactNode
}) {
  return <Data value={data}>{children}</Data>
}

function Count({
  data,
  area
}: {
  data: Promise<AdminNavData>
  area: AdminNavCountKey
}) {
  const count = use(data)[area]
  if (!count) return null
  return (
    <>
      {' '}
      <span className="ml-auto rounded-[var(--radius-pill)] bg-[var(--signal-soft)] px-[var(--space-2)] text-[var(--signal-ink)]">
        {count}
        <span className="sr-only">{' waiting'}</span>
      </span>
    </>
  )
}

/** How many wait in this area; nothing when none do. */
export function AdminNavCount({ area }: { area: AdminNavCountKey }) {
  const data = use(Data)
  if (!data) return null
  return (
    <Suspense fallback={null}>
      <Count data={data} area={area} />
    </Suspense>
  )
}

type Found = { key: string; label: string; href: Route; kind: string }

/** Pages and stores whose name holds every typed word, pages first. */
export function findInAdmin(
  typed: string,
  pages: readonly { key: string; label: string; href: Route }[],
  stores: AdminNavData['stores']
): Found[] {
  const words = typed.toLocaleLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const fits = (name: string) => {
    const lower = name.toLocaleLowerCase()
    return words.every((w) => lower.includes(w))
  }
  return [
    ...pages.filter((p) => fits(p.label)).map((p) => ({ ...p, kind: 'Page' })),
    ...(stores ?? [])
      .filter((s) => fits(s.name))
      .slice(0, 12)
      .map((s) => ({
        key: s.id,
        label: s.name,
        href: `/admin/clients/${s.id}` as Route,
        kind: 'Store'
      }))
  ]
}

function Results({
  typed,
  pages,
  data
}: {
  typed: string
  pages: readonly { key: string; label: string; href: Route }[]
  data: Promise<AdminNavData> | null
}) {
  const stores = data ? use(data).stores : null
  const found = findInAdmin(typed, pages, stores)
  return (
    <div className="flex flex-col gap-[var(--space-2)]">
      {found.length ? (
        <ul aria-label="Found" className="flex flex-col">
          {found.map((f) => (
            <li key={f.key}>
              <Link
                href={f.href}
                className="type-caption flex min-h-9 items-center justify-between gap-[var(--space-2)] rounded-[var(--radius-md)] px-[var(--space-3)] text-[var(--ink)] hover:bg-[var(--mist)]"
              >
                <span className="min-w-0 truncate">{f.label}</span>
                <span className="shrink-0 text-[var(--stone)]">{f.kind}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="type-caption px-[var(--space-3)] text-[var(--stone)]">
          No page or store has this name.
        </p>
      )}
      {data && !stores ? (
        <p className="type-caption px-[var(--space-3)] text-[var(--stone)]">
          Stores could not be read.
        </p>
      ) : null}
      <Link
        href={`/admin/users?q=${encodeURIComponent(typed.trim())}` as Route}
        className="type-caption flex min-h-9 items-center rounded-[var(--radius-md)] px-[var(--space-3)] text-[var(--forest)] underline underline-offset-4 hover:bg-[var(--mist)]"
      >
        Look for a person
      </Link>
    </div>
  )
}

/**
 * The sidebar's middle: a search box, and the menu or what was found. Enter
 * opens the first result; Escape brings the menu back. The current page is
 * scrolled into view when the window is too low for the whole menu.
 */
export function AdminFind({
  pages,
  children
}: {
  pages: readonly { key: string; label: string; href: Route }[]
  children: ReactNode
}) {
  const data = use(Data)
  const [typed, setTyped] = useState('')
  const middle = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = middle.current
    const here = box?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!box || !here) return
    const top = here.offsetTop - box.offsetTop
    if (top + here.offsetHeight > box.clientHeight)
      box.scrollTop = top - box.clientHeight / 2
  }, [])
  return (
    <>
      <label className="relative block">
        <span className="sr-only">Find a page or store</span>
        <Search
          aria-hidden
          size={16}
          strokeWidth={2}
          className="absolute top-1/2 left-[var(--space-3)] -translate-y-1/2 text-[var(--stone)]"
        />
        <input
          type="search"
          value={typed}
          autoComplete="off"
          placeholder="Find a page or store"
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setTyped('')
            if (e.key === 'Enter' && typed.trim())
              middle.current?.querySelector<HTMLElement>('ul a')?.click()
          }}
          className="type-caption h-9 w-full rounded-[var(--radius-md)] border-2 border-transparent bg-[var(--mist)] pr-[var(--space-2)] pl-9 text-[var(--ink)] placeholder:text-[var(--stone)] focus:border-[var(--forest)] focus:bg-[var(--white)] focus:outline-none"
        />
      </label>
      <div ref={middle} className="min-h-0 flex-1 lg:overflow-y-auto">
        {typed.trim() ? (
          <Suspense fallback={null}>
            <Results typed={typed} pages={pages} data={data} />
          </Suspense>
        ) : (
          children
        )}
      </div>
    </>
  )
}
