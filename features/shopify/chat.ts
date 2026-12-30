import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { ShopifyError } from '@/lib/providers/shopify/errors'
import {
  readCodes,
  readStoreCodes,
  searchProducts
} from '@/lib/providers/shopify/reads'
import { parseCode } from '@/features/offers/fields'
import { openStore, storeFailed, type OpenStore } from './connection'
import { shopifyMode } from './mode'

/** One tool answer in the chat holds 10,000 characters of JSON. */
const room = 9_000

/** As many of the items, in order, as one tool answer holds. */
export function fitted<T>(items: T[]): { items: T[]; cut: boolean } {
  let used = 0
  const kept = items.findIndex(
    (item) => (used += JSON.stringify(item).length + 1) > room
  )
  return kept < 0
    ? { items, cut: false }
    : { items: items.slice(0, kept), cut: true }
}

/**
 * What GROS's chat reads from the brand's own store: products by the words
 * of their title, or its discount codes. The chat model chooses which of
 * the two and the words; it never writes a query (documents.ts).
 */
export async function askStore(
  db: SupabaseClient<Database>,
  tenantId: string,
  ask: { what: string | null; words: string | null },
  open: () => Promise<OpenStore | null> = () =>
    openStore(db, tenantId, {
      waitUntil: Date.now() + 6_000,
      timeoutMs: 8_000
    })
): Promise<unknown> {
  if (ask.what !== 'products' && ask.what !== 'codes')
    return { error: 'Set id to products or codes.' }
  const words = ask.words?.trim() ?? ''
  if (ask.what === 'products' && !words)
    return {
      error:
        'Set question to words from the product’s title. For the whole range use the catalog tool.'
    }
  let store: OpenStore | null = null
  try {
    store = await open()
    if (!store)
      return {
        error:
          shopifyMode() === 'off'
            ? 'This tool is not available. Use the catalog tool.'
            : 'No Shopify store is connected. The owner can connect it in Settings → Connections. Use the catalog tool meanwhile.'
      }
    const source = store.live ? {} : { sample: true }
    if (ask.what === 'products') {
      const found = await searchProducts(store.store, words)
      const { items, cut } = fitted(found.products)
      return {
        ...source,
        products: items,
        more: found.more || cut,
        note: 'Read from the store just now. description is the store’s own text. stock null: the store does not count it. canBuy says whether a variant can be ordered; left can be below zero. status draft or archived, or url null: not for sale online. more: other products match too; use more words of the title.'
      }
    }
    const code = words ? parseCode(words) : null
    if (words) {
      if (!code) return { error: 'Set question to one code, or to null.' }
      return {
        ...source,
        code,
        ...((await readCodes(store.store, [code])).get(code) ?? {
          error: 'Shopify did not answer about this code.'
        }),
        note: 'missing: the store has no such code. other: it works but is not a plain percent off. percent null: Shopify does not say how much it gives.'
      }
    }
    const all = await readStoreCodes(store.store)
    const { items, cut } = fitted(
      all.codes.map((c) => ({ ...c, summary: c.summary.slice(0, 120) }))
    )
    return {
      ...source,
      codes: items,
      more: all.more || cut,
      note: 'Codes in the store, working or starting later, the newest first. more: there are others; ask about one by setting question to it. Emails may use only the approved codes of the workspace tool: to use another one, the owner adds it in Settings → Campaign rules.'
    }
  } catch (error) {
    if (!(error instanceof ShopifyError)) throw error
    // One part the key may not read does not end the connection from here:
    // the hourly check, which reads all GROS needs, decides that.
    if (store && error.kind !== 'missing_access')
      await storeFailed(db, tenantId, store.revision, error, 'Chat')
    return {
      error:
        error.kind === 'missing_access'
          ? 'The store’s key may not read this. The owner adds read_products and read_discounts to the app in Shopify.'
          : error.kind === 'rate_limited'
            ? 'Shopify asked to slow down. Try again in a minute.'
            : error.kind === 'unavailable' || error.kind === 'invalid_response'
              ? 'Shopify could not be read just now. Do not treat this as zero stock or no codes.'
              : 'Shopify stopped accepting the connection. The owner connects it again in Settings → Connections.'
    }
  }
}
