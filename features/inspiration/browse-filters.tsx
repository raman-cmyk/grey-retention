'use client'

import { useRouter } from 'next/navigation'
import type { Route } from 'next'
import { useTransition } from 'react'
import { Search } from 'lucide-react'
import { buttonClasses } from '@/components/gros/button'
import type { InspirationBrand, InspirationSelection } from './read-model'

/** Search and brand changes live in the address and work with browser Back. */
export function BrowseFilters({
  selection,
  brands
}: {
  selection: InspirationSelection
  brands: InspirationBrand[]
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const navigate = (data: FormData) => {
    const params = new URLSearchParams()
    for (const key of ['source', 'show', 'brand', 'q']) {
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
      className="flex flex-wrap items-end gap-3"
    >
      <input type="hidden" name="source" value={selection.source} />
      <input type="hidden" name="show" value={selection.show} />
      <label className="min-w-[min(100%,16rem)] flex-1">
        <span className="type-caption mb-2 block text-[var(--stone)]">
          Search this collection
        </span>
        <span className="flex h-[var(--control-sm)] items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--mist)] px-3 focus-within:outline-2 focus-within:outline-offset-2">
          <Search
            size={18}
            aria-hidden
            className="shrink-0 text-[var(--stone)]"
          />
          <input
            key={selection.q ?? ''}
            name="q"
            defaultValue={selection.q ?? ''}
            maxLength={200}
            type="search"
            placeholder="Subject, brand or words in an email"
            className="type-body h-full w-full min-w-0 bg-transparent outline-none"
          />
        </span>
      </label>
      <label className="max-w-full min-w-[min(100%,12rem)]">
        <span className="type-caption mb-2 block text-[var(--stone)]">
          Brand
        </span>
        <select
          name="brand"
          key={[
            selection.source,
            selection.show,
            selection.brand ?? '',
            selection.q ?? ''
          ].join(':')}
          defaultValue={selection.brand ?? ''}
          onChange={(event) => {
            const select = event.currentTarget
            if (!select.form) return
            const data = new FormData(select.form)
            // Capture the choice in this event instead of depending on a
            // second submit event and a controlled select being restored.
            data.set('brand', select.value)
            navigate(data)
          }}
          className="type-body h-[var(--control-sm)] w-full max-w-[18rem] rounded-[var(--radius-sm)] bg-[var(--mist)] px-3"
        >
          <option value="">All brands</option>
          {selection.brand &&
          !brands.some((b) => b.domain === selection.brand) ? (
            <option value={selection.brand}>{selection.brand}</option>
          ) : null}
          {brands.map((brand) => (
            <option key={brand.domain} value={brand.domain}>
              {brand.name} ({brand.emails})
            </option>
          ))}
        </select>
      </label>
      <button
        type="submit"
        disabled={pending}
        className={buttonClasses('main', 'row')}
      >
        {pending ? 'Searching…' : 'Search'}
      </button>
    </form>
  )
}
