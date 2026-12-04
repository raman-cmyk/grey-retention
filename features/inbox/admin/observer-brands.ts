import 'server-only'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { observerAliasSlug } from '../addresses'
import { readInBatches, transportIdsPerRead } from '../in-batches'
import {
  observerEnabled,
  observerSelection,
  type ObserverOverview
} from '../observer-sheet'

/**
 * A brand Grey Observer's people rate Exemplary (owner request, 4 Dec
 * 2026): listed on Admin → Inbox straight from the Sheet, before or after
 * GROS holds any of its emails, for the team to give it a niche.
 */
export type ObserverBrandRow = {
  domain: string
  name: string
  /** Emails Observer's people approved, in the Sheet. */
  approved: number
  /** Of those approved emails, how many GROS has read from Gmail. */
  collected: number
  niche: string | null
  /** Its +alias in GROS, or the one GROS will give it. */
  aliasSlug: string
  /** False until GROS has the brand (its first email, or a niche saved). */
  inGros: boolean
}

export type ObserverBrandsData =
  | { state: 'off' }
  | { state: 'unavailable' }
  | { state: 'ready'; brands: ObserverBrandRow[] }

type Env = Record<string, string | undefined>

/**
 * The Exemplary brands of the Observer Sheet with what GROS holds of each,
 * for platform admins only, read with the admin's own session (row-level
 * security lets platform admins read). Off without `OBSERVER_SOURCE=sheet`;
 * unavailable when the Sheet cannot be read; null when the database cannot
 * be read.
 */
export async function observerBrandsData(
  env: Env = process.env,
  overview: () => Promise<ObserverOverview> = () =>
    observerSelection(env).overview()
): Promise<ObserverBrandsData | null> {
  // The Sheet is read with the server's own credential: admins only.
  await requireRequestContext('admin')
  if (!observerEnabled(env)) return { state: 'off' }
  let sheet: ObserverOverview
  try {
    sheet = await overview()
  } catch {
    return { state: 'unavailable' }
  }
  const db = await createClient()
  if (!db) return null
  const [captures, read] = await Promise.all([
    readInBatches(
      sheet.brands.map((b) => b.domain),
      (batch) =>
        db
          .from('competitor_captures')
          .select('domain,brand_name,niche,alias_slug')
          .eq('synthetic', false)
          .in('domain', batch)
    ),
    // The approved emails GROS has read: the collector records each one
    // under `observer:` and the Sheet row's id.
    readInBatches(
      sheet.emails.map((e) => `observer:${e.id}`),
      (batch) =>
        db
          .from('inbox_messages')
          .select('transport_id')
          .in('transport_id', batch),
      transportIdsPerRead
    )
  ])
  if (captures.error || read.error) return null
  const held = new Map(captures.data.map((c) => [c.domain, c]))
  const seen = new Set(read.data.map((r) => r.transport_id))
  const collected = new Map<string, number>()
  for (const e of sheet.emails)
    if (seen.has(`observer:${e.id}`))
      collected.set(e.domain, (collected.get(e.domain) ?? 0) + 1)
  return {
    state: 'ready',
    brands: sheet.brands.map((b) => {
      const c = held.get(b.domain)
      return {
        domain: b.domain,
        name: c?.brand_name?.trim() || b.domain,
        approved: b.emails,
        collected: collected.get(b.domain) ?? 0,
        niche: c?.niche ?? null,
        aliasSlug: c?.alias_slug ?? observerAliasSlug(b.domain),
        inGros: !!c
      }
    })
  }
}
