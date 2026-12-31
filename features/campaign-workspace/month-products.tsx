'use client'

import { useState } from 'react'
import { Search } from 'lucide-react'
import { PlanChoice } from './month-choice'
import { bestSellers, type SetupProduct } from './setup-defaults'

const mostShown = 4
const mostFound = 5

/** CAMP-MONTH-001: his best sellers to tick, and a search for any other. */
export function MonthProducts({
  products,
  picked,
  pick
}: {
  products: SetupProduct[]
  picked: string[]
  pick: (id: string, on: boolean) => void
}) {
  const [query, setQuery] = useState('')
  const all = bestSellers(products)
  const first = all.slice(0, mostShown)
  const shown = [
    ...first,
    ...all.filter((p) => picked.includes(p.id) && !first.includes(p))
  ]
  const words = query.trim().toLowerCase()
  const found = words
    ? all.filter((p) => p.title.toLowerCase().includes(words))
    : []
  function choose(product: SetupProduct) {
    pick(product.id, true)
    setQuery('')
  }
  return (
    <>
      <div className="month-choices">
        {shown.map((product) => (
          <PlanChoice
            key={product.id}
            label={product.title}
            image={product.image}
            on={picked.includes(product.id)}
            change={(on) => pick(product.id, on)}
          />
        ))}
      </div>
      {all.length > mostShown ? (
        <div className="month-search">
          <div className="month-add">
            <Search size={18} aria-hidden="true" />
            <input
              aria-label="Find another product"
              placeholder="Find another product"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing)
                  return
                event.preventDefault()
                if (found[0]) choose(found[0])
              }}
            />
          </div>
          {words ? (
            found.length ? (
              <ul aria-label="Products found">
                {found.slice(0, mostFound).map((product) => (
                  <li key={product.id}>
                    <button type="button" onClick={() => choose(product)}>
                      {product.title}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p role="status" className="month-hint">
                No product with that name.
              </p>
            )
          ) : null}
        </div>
      ) : null}
    </>
  )
}
