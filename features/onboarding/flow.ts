import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { unstable_rethrow } from 'next/navigation'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { readFooterStyle } from '@/features/brand-footer/data'
import { klaviyoMode } from '@/features/connections/live-klaviyo'
import { connectionVerifier } from '@/features/connections/verifier'
import { offersView, type OffersView } from '@/features/offers/page'
import { klaviyoState, type KlaviyoState } from '@/features/settings/read-model'
import { getServerEnvironment } from '@/lib/env/server'
import type { Database } from '@/lib/supabase/database.types'
import { createClient } from '@/lib/supabase/server'
import { readBrandFound, type BrandFound } from './brand-found'
import { readSetupChoices, type SetupChoices } from './choices'
import {
  klaviyoWorking,
  setupFlow,
  siteDomain,
  type SetupFlow
} from './flow-model'
import { readOnboardingProgress, type OnboardingProgress } from './progress'

type Db = SupabaseClient<Database>

/**
 * The onboarding screen's read model (UI-ONBa, master handoff section 11):
 * the steps and the one that is Now, the brand as saved, the Klaviyo
 * connection, the offers and what the owner chose (`choices`), read with the signed-in member's own client
 * (row rules keep it to the workspace). Every step's state needs every
 * record: when one cannot be read, the flow is unreadable and the screen
 * says so, never a guess. Once a website is saved it also reads what was
 * found there (`readBrandFound`) and the readers' progress (UI-ONBc); each
 * is null when it cannot be read, and the steps still show. While the
 * website's read is queued or under way, Look waits (`siteReading`), and
 * Products while the catalog's is; the owner goes on with the next steps. Both are for the website saved
 * now (ONB-SITEa): a read of a website the owner changed since, however
 * new, counts as no read, and what was found there is not shown.
 */
export type SetupView = {
  state: 'ready' | 'demo' | 'unreadable'
  /** Only the owner saves steps; everyone else sees where setup is. */
  owner: boolean
  /** The workspace's name: the store's name until one is saved. */
  workspaceName: string
  /** The store's timezone, for dates (a code's end). */
  timezone: string
  flow: SetupFlow | null
  /** The brand as saved, with its revision for the next save. */
  brand: {
    name: string
    domain: string
    revision: number
    /** How emails should sound and what to avoid, as saved (optional). */
    voice: string
    prohibitions: string
  } | null
  klaviyo: KlaviyoState | null
  /** A key is checked with Klaviyo itself (KLAVIYO_MODE=live), else its format only. */
  liveKeys: boolean
  /**
   * How a key is checked here: with Klaviyo (`live`), by its format only
   * (`sample`, fake adapters), or not at all (`off`: live adapters without
   * live Klaviyo, so connecting is not switched on).
   */
  keyCheck: 'live' | 'sample' | 'off'
  /** The offers, limits and what a new visitor gets (POP-OFFER-202). */
  shop: OffersView | null
  /** What he chose on Words and Growth, and the pages he confirmed. */
  choices: SetupChoices | null
  /** What was found for the saved website; null before one or when unreadable. */
  found: BrandFound | null
  /** The readers' progress; null before a website or when unreadable. */
  reading: OnboardingProgress | null
}

/** The records the steps are read from; null when one cannot be read. */
export async function setupRecords(db: Db, tenantId: string) {
  const [brand, marks, following, klaviyo, footer, choices] = await Promise.all(
    [
      db
        .from('brand_profiles')
        .select('brand_name,domain,revision,voice,prohibitions')
        .eq('tenant_id', tenantId)
        .maybeSingle(),
      db
        .from('onboarding_steps')
        .select('brand_site,rivals_skipped_at,finished_at')
        .eq('tenant_id', tenantId)
        .maybeSingle(),
      db
        .from('competitor_subscriptions')
        .select('id')
        .eq('tenant_id', tenantId)
        .eq('active', true)
        .limit(1),
      klaviyoState(db, tenantId),
      readFooterStyle(db, tenantId),
      readSetupChoices(db, tenantId)
    ]
  )
  if (brand.error || marks.error || following.error || !klaviyo) return null
  return {
    brand: brand.data,
    marks: marks.data,
    following: following.data?.length ?? 0,
    klaviyo,
    footer,
    choices
  }
}

const settle = <T>(work: Promise<T>) =>
  work.catch((error: unknown) => {
    unstable_rethrow(error)
    return null
  })

/** Onboarding for the signed-in member's workspace. */
export async function setupReadModel(
  context: ClientRequestContext
): Promise<SetupView> {
  const liveKeys = klaviyoMode() === 'live'
  const keyCheck = liveKeys ? 'live' : connectionVerifier() ? 'sample' : 'off'
  const view: SetupView = {
    state: 'unreadable',
    owner: context.tenantRole === 'owner',
    workspaceName: context.tenantName,
    timezone: context.timezone,
    flow: null,
    brand: null,
    klaviyo: null,
    liveKeys,
    keyCheck,
    shop: null,
    choices: null,
    found: null,
    reading: null
  }
  if (getServerEnvironment().AUTH_MODE === 'demo')
    return { ...view, state: 'demo' }
  const db = await createClient()
  if (!db) return view
  const [records, shop] = await Promise.all([
    settle(setupRecords(db, context.tenantId)),
    settle(offersView(context))
  ])
  // Offers is a step: without them its state is not known.
  if (!records || !shop) return view
  const { brand, marks } = records
  const site = siteDomain(brand?.domain)
  const [found, reading] = site
    ? await Promise.all([
        settle(readBrandFound(db, context.tenantId, site)),
        // Only this website's reads: one of a website changed since is not its read.
        settle(readOnboardingProgress(db, context.tenantId, new Date(), site))
      ])
    : [null, null]
  const underWay = (key: 'site' | 'catalog') => {
    const state = reading?.steps.find((s) => s.key === key)?.state
    return state === 'waiting' || state === 'working'
  }
  return {
    ...view,
    state: 'ready',
    flow: setupFlow({
      domain: brand?.domain ?? null,
      confirmedSite: marks?.brand_site ?? null,
      klaviyoWorking: klaviyoWorking(records.klaviyo, liveKeys),
      offersSet: shop.maxDiscountPercent !== null && shop.plan !== null,
      footerChosen: records.footer !== null,
      confirmed: records.choices.confirmed,
      following: records.following,
      rivalsSkipped: !!marks?.rivals_skipped_at,
      finished: !!marks?.finished_at,
      siteReading: underWay('site'),
      catalogReading: underWay('catalog'),
      tracked: !!marks
    }),
    brand: brand
      ? {
          name: brand.brand_name,
          domain: brand.domain,
          revision: brand.revision,
          voice: brand.voice,
          prohibitions: brand.prohibitions
        }
      : null,
    klaviyo: records.klaviyo,
    shop,
    choices: records.choices,
    found,
    reading
  }
}
