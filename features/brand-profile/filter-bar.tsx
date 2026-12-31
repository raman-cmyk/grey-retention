'use client'

import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { number } from './parts'

/** The filters with how many each holds, and the search beside them. */
export function FilterBar<K extends string>({
  filters,
  filter,
  onFilter,
  query,
  onQuery,
  search
}: {
  filters: readonly { key: K; label: string; count: number }[]
  filter: K
  onFilter: (key: K) => void
  query: string
  onQuery: (text: string) => void
  /** "Search products". */
  search: string
}) {
  // A filter with nothing in it is left out, unless it is the open one.
  const shown = filters.filter(
    (f, i) => i === 0 || f.count > 0 || f.key === filter
  )
  return (
    <div className="flex min-w-0 grow items-center gap-[var(--space-4)]">
      <div
        role="group"
        aria-label="Show"
        className="flex shrink-0 rounded-[var(--radius-pill)] bg-[var(--white)] p-[var(--space-1)]"
      >
        {shown.map(({ key, label, count }) => (
          <button
            key={key}
            type="button"
            aria-pressed={key === filter}
            onClick={() => onFilter(key)}
            className={cn(
              'type-body-strong flex h-[var(--control-sm)] cursor-pointer items-center gap-[var(--space-2)] rounded-[var(--radius-pill)] px-[var(--space-4)] whitespace-nowrap',
              key === filter ? 'bg-[var(--lime)]' : ''
            )}
          >
            {label}
            <span className="type-body tabular-nums opacity-70">
              {number(count)}
            </span>
          </button>
        ))}
      </div>
      <label className="flex h-[calc(var(--control-sm)+2*var(--space-1))] max-w-[300px] min-w-0 grow items-center gap-[var(--space-3)] rounded-[var(--radius-pill)] bg-[var(--white)] px-[var(--space-5)] focus-within:outline-2 focus-within:outline-[var(--forest)]">
        <Search
          aria-hidden
          size={18}
          className="shrink-0 text-[var(--stone)]"
        />
        <input
          type="search"
          aria-label={search}
          placeholder={search}
          maxLength={100}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          className="type-body w-full min-w-0 bg-transparent outline-none [&::-webkit-search-cancel-button]:grayscale"
        />
      </label>
    </div>
  )
}

/** Nothing matches, in words; the number found, for screen readers. */
export function Found({ count, query }: { count: number; query: string }) {
  return (
    <p
      role="status"
      className={
        count ? 'sr-only' : 'type-body px-[var(--space-2)] text-[var(--stone)]'
      }
    >
      {count
        ? `${number(count)} found`
        : query
          ? `Nothing matches “${query}”.`
          : 'Nothing here yet.'}
    </p>
  )
}
