import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { observerAliasSlug } from '../addresses'
import { readInBatches } from '../in-batches'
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
  /** Its emails GROS holds and shows (not removed). */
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
 * read with the admin's own session (row-level security lets platform
 * admins read). Off without `OBSERVER_SOURCE=sheet`; unavailable when the
 * Sheet cannot be read; null when the database cannot be read.
 */
export async function observerBrandsData(
  env: Env = process.env,
  overview: () => Promise<ObserverOverview> = () =>
    observerSelection(env).overview()
): Promise<ObserverBrandsData | null> {
  if (!observerEnabled(env)) return { state: 'off' }
  let sheet: ObserverOverview
  try {
    sheet = await overview()
  } catch {
    return { state: 'unavailable' }
  }
  const db = await createClient()
  if (!db) return null
  const domains = sheet.brands.map((b) => b.domain)
  const captures = await readInBatches(domains, (batch) =>
    db
      .from('competitor_captures')
      .select('id,domain,brand_name,niche,alias_slug')
      .eq('synthetic', false)
      .in('domain', batch)
  )
  if (captures.error) return null
  const counts = await Promise.all(
    captures.data.map((c) =>
      db
        .from('competitor_emails')
        .select('id', { count: 'exact', head: true })
        .eq('capture_id', c.id)
        .is('removed_at', null)
    )
  )
  if (counts.some((c) => c.error)) return null
  const held = new Map(
    captures.data.map((c, i) => [c.domain, { ...c, emails: counts[i].count }])
  )
  return {
    state: 'ready',
    brands: sheet.brands.map((b) => {
      const c = held.get(b.domain)
      return {
        domain: b.domain,
        name: c?.brand_name?.trim() || b.domain,
        approved: b.emails,
        collected: c?.emails ?? 0,
        niche: c?.niche ?? null,
        aliasSlug: c?.alias_slug ?? observerAliasSlug(b.domain),
        inGros: !!c
      }
    })
  }
}
