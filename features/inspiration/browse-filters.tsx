'use client'

import { useRouter } from 'next/navigation'
import type { Route } from 'next'
import { useId, useTransition, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import type {
  InspirationBrand,
  InspirationSelection,
  InspirationType
} from './read-model'
import { emailTypeName } from '@/features/library/reference-library/model'

/**
 * Search, brand and email type changes live in the address and work with
 * browser Back.
 */
export function BrowseFilters({
  selection,
  brands,
  types = [],
  formats
}: {
  selection: InspirationSelection
  brands: InspirationBrand[]
  /** The email types the listed emails have; none hides the type filter. */
  types?: InspirationType[]
  formats?: ReactNode
}) {
  const searchId = useId()
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const navigate = (data: FormData) => {
    const params = new URLSearchParams()
    for (const key of ['source', 'show', 'brand', 'type', 'q']) {
      const value = String(data.get(key) ?? '').trim()
      if (
        value &&
        !(key === 'source' && value === 'competitors') &&
        !(key === 'show' && value === 'all')
      )
        params.set(key, value)
    }
    const query = params.toString()
    startTransition(() =>
      router.push((query ? `/inspiration?${query}` : '/inspiration') as Route, {
        scroll: false
      })
    )
  }
  // Picking from a list goes at once, with the choice captured in this event
  // instead of depending on a second submit event.
  const pick = (name: 'brand' | 'type', select: HTMLSelectElement) => {
    if (!select.form) return
    const data = new FormData(select.form)
    data.set(name, select.value)
    navigate(data)
  }
  const selectKey = [
    selection.source,
    selection.show,
    selection.brand ?? '',
    selection.type ?? '',
    selection.q ?? ''
  ].join(':')
  return (
    <form
      role="search"
      aria-label="Search emails"
      action="/inspiration"
      aria-busy={pending}
      onSubmit={(event) => {
        event.preventDefault()
        navigate(new FormData(event.currentTarget))
      }}
      className="flex flex-wrap items-center gap-3"
    >
      <input type="hidden" name="source" value={selection.source} />
      <input type="hidden" name="show" value={selection.show} />
      <div className="min-w-[min(100%,16rem)] flex-1">
        <label htmlFor={searchId} className="sr-only">
          Search emails
        </label>
        <div className="flex h-[var(--control-sm)] items-center rounded-[var(--radius-sm)] bg-[var(--mist)] pl-4 focus-within:outline-2 focus-within:outline-offset-2">
          <input
            id={searchId}
            key={selection.q ?? ''}
            name="q"
            defaultValue={selection.q ?? ''}
            maxLength={200}
            type="search"
            placeholder="Search emails"
            className="type-body h-full w-full min-w-0 bg-transparent outline-none"
          />
          <button
            type="submit"
            disabled={pending}
            aria-busy={pending}
            aria-label={pending ? 'Searching…' : 'Search'}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-[var(--stone)] hover:text-[var(--ink)] focus-visible:outline-2 disabled:opacity-40"
          >
            <Search size={18} aria-hidden />
          </button>
        </div>
      </div>
      <label className="max-w-full min-w-[min(100%,10rem)] sm:max-w-[13rem]">
        <span className="sr-only">Brand</span>
        <select
          name="brand"
          key={selectKey}
          defaultValue={selection.brand ?? ''}
          onChange={(event) => pick('brand', event.currentTarget)}
          className="type-body h-[var(--control-sm)] w-full max-w-[18rem] rounded-[var(--radius-sm)] bg-[var(--mist)] px-3"
        >
          <option value="">All brands</option>
          {selection.brand &&
          !brands.some((b) => b.domain === selection.brand) ? (
            <option value={selection.brand}>{selection.brand}</option>
          ) : null}
          {brands.map((brand) => (
            <option key={brand.domain} value={brand.domain}>
              {brand.name}
            </option>
          ))}
        </select>
      </label>
      {types.length || selection.type ? (
        <label className="max-w-full min-w-[min(100%,10rem)] sm:max-w-[13rem]">
          <span className="sr-only">Email type</span>
          <select
            name="type"
            key={selectKey}
            defaultValue={selection.type ?? ''}
            onChange={(event) => pick('type', event.currentTarget)}
            className="type-body h-[var(--control-sm)] w-full max-w-[18rem] rounded-[var(--radius-sm)] bg-[var(--mist)] px-3"
          >
            <option value="">All email types</option>
            {selection.type && !types.some((t) => t.type === selection.type) ? (
              <option value={selection.type}>
                {emailTypeName(selection.type)}
              </option>
            ) : null}
            {types.map((t) => (
              <option key={t.type} value={t.type}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {formats}
    </form>
  )
}
