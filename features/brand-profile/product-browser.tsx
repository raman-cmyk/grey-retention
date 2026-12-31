'use client'

import { useState, type ReactNode } from 'react'
import { matches, productFilters, type ProductFilter } from './browse'
import { FilterBar, Found } from './filter-bar'
import type { KnownProduct } from './known'
import { Section } from './parts'
import { ProductTable } from './product-table'

/** Products with filters and a search over them (UI-BRAND-12). */
export function ProductBrowser({
  products,
  owner,
  children
}: {
  /** In the page's order: best sellers first. */
  products: readonly KnownProduct[]
  owner: boolean
  /** The page as it is with no filter and no search. */
  children: ReactNode
}) {
  const [filter, setFilter] = useState<ProductFilter>('all')
  const [typed, setTyped] = useState('')
  const query = typed.trim()
  if (!products.length) return children
  const { label, has } = productFilters.find((f) => f.key === filter)!
  const shown = products.filter((p) => has(p) && matches(query, p.title))
  const everything = filter === 'all' && !query
  const title = filter === 'all' ? 'Products' : label
  return (
    <>
      <FilterBar
        filters={productFilters.map((f) => ({
          key: f.key,
          label: f.label,
          count: products.filter(f.has).length
        }))}
        filter={filter}
        onFilter={setFilter}
        query={typed}
        onQuery={setTyped}
        search="Search products"
      />
      {everything ? null : <Found count={shown.length} query={query} />}
      {everything ? (
        children
      ) : shown.length ? (
        <Section title={title}>
          <ProductTable products={shown} label={title} owner={owner} />
        </Section>
      ) : null}
    </>
  )
}
