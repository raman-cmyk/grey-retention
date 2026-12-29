'use client'
import { Check, Package } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { needDefinitions } from '@/features/needs/registry'
import { setupCall } from './setup-client'
import {
  bestSellers,
  mostSetupProducts,
  type SetupProduct
} from './setup-defaults'

/** `none` for staff, who plan in the GROS chat instead. */
export type SequenceProductsState =
  | { state: 'none' }
  | { state: 'loading' }
  | { state: 'unread'; message: string }
  | { state: 'ready'; products: SetupProduct[] }

/** The store's own products an email may show, best sellers first. */
export function useSequenceProducts(wanted: boolean): {
  store: SequenceProductsState
  again: () => void
} {
  const [store, setStore] = useState<SequenceProductsState>({
    state: 'loading'
  })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!wanted) return
    let live = true
    setupCall<{ options: { products: SetupProduct[] } }>({
      op: 'options'
    }).then(
      ({ options }) => {
        if (live)
          setStore({ state: 'ready', products: bestSellers(options.products) })
      },
      (e: unknown) => {
        if (live)
          setStore({
            state: 'unread',
            message:
              e instanceof Error
                ? e.message
                : 'Your products could not be read just now.'
          })
      }
    )
    return () => {
      live = false
    }
  }, [wanted, attempt])
  return {
    store: wanted ? store : { state: 'none' },
    again: () => {
      setStore({ state: 'loading' })
      setAttempt((n) => n + 1)
    }
  }
}

/** Without a search: the chosen ones and the best sellers after them. */
const shownFirst = 6

/** CAMP-SEQ-PRODUCT-001: what the sequence is about, picked from real products. */
export function SequenceProducts({
  store,
  picked,
  onPick,
  again
}: {
  store: SequenceProductsState
  picked: string[]
  onPick: (ids: string[]) => void
  again: () => void
}) {
  const [search, setSearch] = useState('')
  if (store.state === 'none') return null
  if (store.state === 'loading')
    return <p role="status">Reading your products…</p>
  if (store.state === 'unread')
    return (
      <p role="alert" className="sequence-warning">
        {store.message}{' '}
        <button type="button" className="campaign-text-button" onClick={again}>
          Try again
        </button>
      </p>
    )
  const { products } = store
  const words = search.trim().toLowerCase()
  const found = products.filter((p) => p.title.toLowerCase().includes(words))
  // Best sellers stay where they are when one is picked; a pick from further
  // down stands after them.
  const first = found.slice(0, shownFirst)
  const shown = [
    ...first,
    ...products.filter((p) => picked.includes(p.id) && !first.includes(p))
  ]
  return (
    <fieldset className="sequence-products">
      <legend>Products · choose up to {mostSetupProducts}</legend>
      {products.length > shownFirst ? (
        <input
          type="search"
          className="campaign-input"
          aria-label="Search products"
          placeholder="Search products"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      ) : null}
      {products.length && !found.length ? <p>No matching products</p> : null}
      {!products.length ? (
        <p>
          GROS has no product ready to show yet.{' '}
          <Link href={needDefinitions.product.fix!.href}>See products</Link>
        </p>
      ) : (
        <div className="sequence-product-grid">
          {shown.map((p) => {
            const on = picked.includes(p.id)
            return (
              <button
                type="button"
                key={p.id}
                aria-pressed={on}
                disabled={!on && picked.length >= mostSetupProducts}
                onClick={() =>
                  onPick(
                    on ? picked.filter((id) => id !== p.id) : [...picked, p.id]
                  )
                }
              >
                <span className="sequence-product-photo" aria-hidden="true">
                  {p.image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- the store's own catalog photo
                    <img src={p.image} alt="" loading="lazy" />
                  ) : (
                    <Package size={20} />
                  )}
                </span>
                <span className="sequence-product-title">{p.title}</span>
                {on ? <Check size={16} aria-hidden="true" /> : null}
              </button>
            )
          })}
        </div>
      )}
    </fieldset>
  )
}
