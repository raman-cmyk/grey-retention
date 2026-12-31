import 'server-only'
import { readOwnerLook } from '@/features/brand-look/choice'
import { readSiteColors } from '@/features/brand-look/site-colors'
import type { SupabaseClient } from '@supabase/supabase-js'
import { angleDb } from '@/features/angles/store'
import { countedFindings } from '@/features/brand-data/read'
import { fromBook, fromSources, hasWords } from '@/features/brand-data/coverage'
import { designDb } from '@/features/client-design/store'
import { klaviyoMode } from '@/features/connections/live-klaviyo'
import { klaviyoMcpState, klaviyoState } from '@/features/settings/read-model'
import { isNonProduct } from '@/features/onboarding/catalog/non-product'
import { listCatalog } from '@/features/onboarding/catalog/read'
import { klaviyoWorking, siteDomain } from '@/features/onboarding/flow-model'
import { readPhotoLibrary } from '@/features/onboarding/photo-library'
import { approvedCodesOrNull, untyped } from '@/features/popups/data'
import {
  cleanPhoto,
  photoCheckSchema,
  samplesAllowed
} from '@/features/popups/photo-check'
import { readStoreEmbed } from '@/features/popups/store-embed'
import { readPages } from '@/lib/db/read-pages'
import { logger } from '@/lib/logger'
import type { Database } from '@/lib/supabase/database.types'
import { evaluateNeeds, type Need, type NeedFacts } from './registry'

/**
 * ONB-201: the facts behind the needs list, from saved records only. Each
 * fact is read by itself: a failed read makes that fact null (logged with
 * its code), so it shows as "could not check" and is never called missing.
 *
 * Works with a signed-in member's client and with the service client of the
 * daily check, which has no row rules: every read names the workspace.
 */
type Db = SupabaseClient<Database>

export type ReadNeedsOptions = {
  /** The Claude sign-ins and the chat sign-in's renewals need it. */
  service?: Db | null
  /** Who is looking. Not used today: any active owner's Claude counts. */
  userId?: string
  now?: number
}

const hour = 3_600_000
/** A read that has not moved for this long is stuck, not "being read". */
export const readStuckMs = 48 * hour
/** How long a new Klaviyo connection may wait for its first catalog read. */
export const firstCatalogMs = 24 * hour
const hex = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
/** Photo addresses asked for in one request, and requests side by side. */
const photoGroup = 40
const photoGroups = 6

const jobKinds = {
  site: 'brand.read_site',
  catalog: 'brand.read_catalog',
  history: 'brand.read_history',
  reviews: 'brand.read_reviews',
  book: 'brand.write_book'
} as const
type JobKey = keyof typeof jobKinds
const openJob = new Set(['queued', 'leased', 'running', 'retry_wait'])

type Reply<T> = { data: T; error: unknown }
async function must<T>(query: PromiseLike<Reply<T>>): Promise<T> {
  const { data, error } = await query
  if (error) throw error
  return data
}

/** Reads once, when first asked for. */
function once<T>(read: () => Promise<T>) {
  let work: Promise<T> | undefined
  return () => (work ??= read())
}

const codeOf = (error: unknown) =>
  String((error as { code?: unknown } | null)?.code ?? 'need_unread')

export async function readNeedFacts(
  db: Db,
  tenantId: string,
  options: ReadNeedsOptions = {}
): Promise<NeedFacts> {
  const now = options.now ?? Date.now()
  const service = options.service ?? null
  const live = klaviyoMode() === 'live'

  const fact = async <T>(
    name: keyof NeedFacts,
    read: () => Promise<T | null>
  ): Promise<T | null> => {
    try {
      return await read()
    } catch (error) {
      logger.warn('needs.fact_unread', { fact: name, code: codeOf(error) })
      return null
    }
  }

  const profile = once(async () => {
    const row = await must(
      db
        .from('brand_profiles')
        .select('domain,voice,revision,approved_revision,synthetic')
        .eq('tenant_id', tenantId)
        .maybeSingle()
    )
    return {
      row,
      site: siteDomain(row?.domain),
      synthetic: row?.synthetic === true
    }
  })
  const catalogStatus = once(() =>
    must(
      db
        .from('catalog_status')
        .select('live')
        .eq('tenant_id', tenantId)
        .maybeSingle()
    )
  )
  const klaviyo = once(async () => {
    const state = await klaviyoState(db, tenantId)
    if (!state)
      throw Object.assign(new Error('klaviyo'), { code: 'klaviyo_unread' })
    return state
  })
  const connection = once(() =>
    must(
      db
        .from('workspace_connections')
        .select('updated_at')
        .eq('tenant_id', tenantId)
        .eq('provider', 'klaviyo')
        .maybeSingle()
    )
  )
  /** The newest read of one kind; a website's read only for this website. */
  const newestJob = (kind: JobKey) => async () => {
    let query = db
      .from('job_runs')
      .select('status,updated_at')
      .eq('tenant_id', tenantId)
      .eq('kind', jobKinds[kind])
    if (kind === 'site') {
      const { site } = await profile()
      if (!site) return null
      query = query.eq('input->>domain', site)
    }
    const rows = await must(
      query.order('created_at', { ascending: false }).limit(1)
    )
    return rows?.[0] ?? null
  }
  const jobs = {
    site: once(newestJob('site')),
    catalog: once(newestJob('catalog')),
    history: once(newestJob('history')),
    reviews: once(newestJob('reviews')),
    book: once(newestJob('book'))
  }
  const reading = async (...kinds: JobKey[]) => {
    const rows = await Promise.all(kinds.map((kind) => jobs[kind]()))
    return rows.some(
      (job) =>
        !!job &&
        openJob.has(job.status) &&
        now - Date.parse(job.updated_at) < readStuckMs
    )
  }
  /** Its own catalog: a sample one only for a sample brand. */
  const ownCatalog = async () => {
    const [status, { synthetic }] = await Promise.all([
      catalogStatus(),
      profile()
    ])
    return status && (status.live || synthetic) ? status : null
  }
  /** The catalog is being read, or a new connection waits for its first read. */
  const catalogReading = async () => {
    if (await reading('catalog')) return true
    if ((await ownCatalog()) || (await jobs.catalog())) return false
    if (!klaviyoWorking(await klaviyo(), live)) return false
    const row = await connection()
    return !!row && now - Date.parse(row.updated_at) < firstCatalogMs
  }

  /**
   * The chat's own Klaviyo sign-in, only when it surely ended: it belongs to
   * another Klaviyo account than the key, or Klaviyo refused to renew it
   * (`refused_revision`; signing in again starts a new revision). Time that
   * ran out alone proves nothing: chat renews on use, and an outage passes.
   */
  const chatEnded = async (): Promise<boolean> => {
    if (!service) {
      const status = await klaviyoMcpState(db, tenantId)
      return !!status?.configured && !status.matched
    }
    const [chat, key] = await Promise.all([
      must(
        untyped(service)
          .from('klaviyo_mcp_connections')
          .select('account_id,revision,refused_revision')
          .eq('tenant_id', tenantId)
          .maybeSingle()
      ),
      must(
        service
          .from('klaviyo_credentials')
          .select('klaviyo_account_id')
          .eq('tenant_id', tenantId)
          .maybeSingle()
      )
    ])
    if (!chat) return false
    if (key && chat.account_id !== key.klaviyo_account_id) return true
    return chat.refused_revision === chat.revision
  }

  /**
   * What the needs use of the popups. The server role reaches those tables
   * only through a command; a member reads the rows his own rules allow.
   */
  type Popup = {
    id: string
    status: string
    published_at: string | null
    installed_seen_at: string | null
  }
  const popupFacts = once(async () => {
    const since = (await connection())?.updated_at ?? null
    if (service) {
      const facts = (await must(
        untyped(service).rpc('need_popup_facts', {
          t: tenantId,
          key_since: since
        })
      )) as { keyRefused?: unknown; popups?: unknown } | null
      if (!facts || !Array.isArray(facts.popups))
        throw Object.assign(new Error('popups'), { code: 'popups_unread' })
      return {
        keyRefused: facts.keyRefused === true,
        popups: facts.popups as Popup[]
      }
    }
    const [refused, popups] = await Promise.all([
      since
        ? must(
            untyped(db)
              .from('popup_signups')
              .select('id')
              .eq('tenant_id', tenantId)
              .eq('state', 'failed')
              .like(
                'state_detail',
                'Not sent: your Klaviyo key no longer works%'
              )
              .gt('updated_at', since)
              .limit(1)
          )
        : null,
      must(
        untyped(db)
          .from('brand_popups')
          .select('id,status,published_at,installed_seen_at')
          .eq('tenant_id', tenantId)
          .in('status', ['published', 'paused', 'draft'])
          .order('updated_at', { ascending: false })
          .limit(50)
      )
    ])
    return {
      keyRefused: !!refused?.length,
      popups: (popups ?? []) as unknown as Popup[]
    }
  })

  const readKlaviyo = async (): Promise<NeedFacts['klaviyo']> => {
    if (!live) return { state: 'sample', chatEnded: false }
    const state = await klaviyo()
    if (
      state.status === 'none' ||
      state.status === 'disconnected' ||
      state.mode !== 'live'
    )
      return { state: 'none', chatEnded: false }
    if (!klaviyoWorking(state, live))
      return { state: 'refused', chatEnded: false }
    // The popup builder's rule (`klaviyoGate`): a sign-up Klaviyo turned
    // down since the key was connected. Read here because the gate opens
    // when it cannot read, and that must not count as a working key.
    if ((await popupFacts()).keyRefused)
      return { state: 'refused', chatEnded: false }
    // The key's own state is known: a chat read that fails never hides it.
    const ended = await chatEnded().catch((error: unknown) => {
      logger.warn('needs.chat_unread', { code: codeOf(error) })
      return false
    })
    return { state: 'working', chatEnded: ended }
  }

  const readWebsite = async (): Promise<NeedFacts['website']> => {
    const { site } = await profile()
    if (!site) return { domain: null, confirmed: false, reading: false }
    const marks = await must(
      db
        .from('onboarding_steps')
        .select('brand_site,finished_at')
        .eq('tenant_id', tenantId)
        .maybeSingle()
    )
    // No row: a workspace from before setup existed. It is never sent there,
    // so its saved website is taken as the owner's.
    const confirmed = !marks || !!marks.finished_at || marks.brand_site === site
    return {
      domain: site,
      confirmed,
      reading: confirmed ? false : await reading('site')
    }
  }

  const readProducts = async (): Promise<NeedFacts['products']> => {
    const status = await ownCatalog()
    const own = status
      ? (await listCatalog(db, tenantId, { synthetic: !status.live })).filter(
          (p) =>
            // One that lacks only its photo is still a product to show.
            (p.featurable || p.hiddenReason === 'no_image') &&
            !isNonProduct({ title: p.title })
        )
      : []
    const stockKnown = own.filter((p) => p.stock !== null).length
    return {
      showable: own.length,
      withPhoto: own.filter((p) => p.image).length,
      stockKnown,
      reading: own.length && stockKnown ? false : await catalogReading()
    }
  }

  const readLogo = async (): Promise<NeedFacts['logo']> => {
    const [{ site }, row] = await Promise.all([
      profile(),
      must(
        db
          .from('brand_logos')
          .select('domain,on_light,on_dark')
          .eq('tenant_id', tenantId)
          .maybeSingle()
      )
    ])
    // A logo from a website the owner has since changed is not his.
    const own = row && site && row.domain === site ? row : null
    const onLight = !!own?.on_light
    const onDark = !!own?.on_dark
    return {
      onLight,
      onDark,
      reading: onLight && onDark ? false : await reading('site')
    }
  }

  const readColors = async (): Promise<NeedFacts['colors']> => {
    const row = await must(
      db
        .from('brand_kits')
        .select('colors')
        .eq('tenant_id', tenantId)
        .maybeSingle()
    )
    const count = new Set(
      (row?.colors ?? []).filter((c) => hex.test(c)).map((c) => c.toLowerCase())
    ).size
    if (count >= 2) return { count, reading: false }
    // UI-BRAND-12: what GROS found on his website waits for his pick.
    const [{ site }, found, { mainColor }] = await Promise.all([
      profile(),
      readSiteColors(db, tenantId),
      readOwnerLook(db, tenantId)
    ])
    if (!mainColor && found?.colors.length && site && found.domain === site)
      return { count, found: found.colors.length, reading: false }
    return { count, reading: await reading('site') }
  }

  const readPhotos = async (): Promise<NeedFacts['photos']> => {
    const [library, own] = await Promise.all([
      readPhotoLibrary(db, tenantId),
      ownCatalog()
    ])
    const urls = library
      .filter((p) => p.source === 'site' || own)
      .map((p) => p.url)
    const samples = samplesAllowed()
    const total = { clean: 0, waiting: 0, failed: 0 }
    const size = photoGroup * photoGroups
    // Best photos first, and no more reads once a clean one is found.
    for (let at = 0; at < urls.length && !total.clean; at += size) {
      const groups = Array.from({ length: photoGroups }, (_, i) =>
        urls.slice(at + i * photoGroup, at + (i + 1) * photoGroup)
      ).filter((g) => g.length)
      const pages = await Promise.all(
        groups.map((group) =>
          must(
            untyped(db)
              .from('brand_photo_checks')
              .select(
                'status,attempts,checked_by,has_text,text_coverage,photo_type,has_badges_or_arrows,has_watermark,focal_x,focal_y'
              )
              .eq('tenant_id', tenantId)
              .in('url', group)
          )
        )
      )
      for (const row of pages.flatMap((page) => page ?? [])) {
        if (row.status === 'failed' && Number(row.attempts) >= 4) total.failed++
        else if (
          row.status !== 'done' ||
          // A sample answer in production: a real model looks again.
          (row.checked_by !== 'model' && !samples)
        )
          total.waiting++
        else {
          const check = photoCheckSchema.safeParse({
            hasText: row.has_text,
            textCoverage: Number(row.text_coverage),
            type: row.photo_type,
            hasBadgesOrArrows: row.has_badges_or_arrows,
            hasWatermark: row.has_watermark,
            focalX: Number(row.focal_x),
            focalY: Number(row.focal_y)
          })
          if (check.success && cleanPhoto(check.data)) total.clean++
        }
      }
    }
    // No photo yet while its sources are still being read: one is on its way.
    if (!urls.length && ((await reading('site')) || (await catalogReading())))
      total.waiting = 1
    return total
  }

  const book = once(async () => {
    const [rows, { synthetic }] = await Promise.all([
      must(
        db
          .from('brand_books')
          .select('content')
          .eq('tenant_id', tenantId)
          .order('version', { ascending: false })
          .limit(1)
      ),
      profile()
    ])
    const content: unknown = rows?.[0]?.content ?? null
    // A book made from sample data says nothing about a real brand.
    const sample = (content as { sample?: unknown } | null)?.sample === true
    return {
      written: fromBook(content),
      observed: !(sample && !synthetic)
    }
  })
  /** Where a topic's findings came from, in plain words. */
  const sourceOf = async (topic: 'tone' | 'audience') => {
    const [rows, status, { synthetic }] = await Promise.all([
      must(
        db
          .from('brand_findings')
          .select('source,topic,pass,confidence')
          .eq('tenant_id', tenantId)
          .eq('topic', topic)
          .is('superseded_at', null)
          .order('confidence', { ascending: false })
          .limit(200)
      ),
      catalogStatus(),
      profile()
    ])
    const { topics } = countedFindings(rows ?? [], {
      catalogLive: status?.live === true,
      synthetic
    })
    return (
      fromSources(topics[topic]?.sources ?? []) || 'From what GROS read for you'
    )
  }
  const understanding = () => reading('site', 'history', 'reviews', 'book')

  const readVoice = async (): Promise<NeedFacts['voice']> => {
    const { row } = await profile()
    const approved =
      row?.approved_revision != null &&
      row.approved_revision === row.revision &&
      hasWords(row.voice)
    if (approved)
      return { ready: true, source: 'Approved by you', reading: false }
    const { written, observed } = await book()
    if (written?.owner.voice)
      return { ready: true, source: 'Approved by you', reading: false }
    if (observed && written?.lines.voice)
      return { ready: true, source: await sourceOf('tone'), reading: false }
    return { ready: false, source: null, reading: await understanding() }
  }

  const readCustomers = async (): Promise<NeedFacts['customers']> => {
    const { written, observed } = await book()
    if (observed && written?.lines.customersWho)
      return { ready: true, source: await sourceOf('audience'), reading: false }
    return { ready: false, source: null, reading: await understanding() }
  }

  const readAngles = async (): Promise<NeedFacts['angles']> => {
    const { data, error } = await untyped(db)
      .from('brand_angles')
      .select('id,state,ad_source')
      .eq('tenant_id', tenantId)
      .in('state', ['approved', 'suggested'])
      .limit(500)
    // The angle list has not been added to this app yet.
    if (error && ['PGRST205', '42P01'].includes(error.code ?? ''))
      return { available: false, approved: 0, waiting: 0 }
    if (error) throw error
    const suggested = (data ?? []).filter((r) => r.state === 'suggested')
    const approved = (data ?? []).filter((r) => r.state === 'approved').length
    // What waits is only shown while none is approved. It counts what the
    // Angles page offers: a suggestion from an ad, or one that an email that
    // is read uses, never one whose emails are to be read again (ANGLE-005).
    if (approved || !suggested.length)
      return { available: true, approved, waiting: suggested.length }
    const used = await readPages((from, to) =>
      angleDb(db)
        .from('klaviyo_campaigns')
        .select('angle_id')
        .eq('tenant_id', tenantId)
        .eq('status', 'sent')
        .not('angle_id', 'is', null)
        .not('angle_read_at', 'is', null)
        .order('message_id')
        .range(from, to)
    )
    if (used.error) throw used.error
    const inUse = new Set<unknown>((used.data ?? []).map((e) => e.angle_id))
    return {
      available: true,
      approved,
      waiting: suggested.filter((a) => a.ad_source || inUse.has(a.id)).length
    }
  }

  const readClaude = async (): Promise<NeedFacts['claude']> => {
    if (!service) return null
    // The connector takes active owners only (`authenticateClaude`).
    const members = await must(
      service
        .from('tenant_memberships')
        .select('profile_id')
        .eq('tenant_id', tenantId)
        .eq('role', 'owner')
        .eq('status', 'active')
        .limit(50)
    )
    if (!members?.length) return { state: 'none' }
    const owners = await must(
      service
        .from('profiles')
        .select('id')
        .in(
          'id',
          members.map((m) => m.profile_id)
        )
        .eq('status', 'active')
    )
    if (!owners?.length) return { state: 'none' }
    // Without a renewal date the sign-in was never finished.
    const rows = await must(
      designDb(service)
        .from('client_design_credentials')
        .select('refresh_expires,revoked_at')
        .eq('tenant_id', tenantId)
        .in(
          'actor_id',
          owners.map((o) => o.id)
        )
        .not('refresh_expires', 'is', null)
        .order('refresh_expires', { ascending: false })
        .limit(50)
    )
    if (!rows?.length) return { state: 'none' }
    return {
      state: rows.some(
        (r) => !r.revoked_at && Date.parse(String(r.refresh_expires)) > now
      )
        ? 'connected'
        : 'ended'
    }
  }

  const [
    klaviyoFact,
    website,
    offerLimit,
    products,
    logo,
    colors,
    photos,
    voice,
    customers,
    angles,
    rivals,
    storeLine,
    codes,
    claude
  ] = await Promise.all([
    fact('klaviyo', readKlaviyo),
    fact('website', readWebsite),
    fact('offerLimit', async () => {
      const row = await must(
        db
          .from('brand_offers')
          .select('max_discount_percent')
          .eq('tenant_id', tenantId)
          .maybeSingle()
      )
      return { percent: row ? Number(row.max_discount_percent) : null }
    }),
    fact('products', readProducts),
    fact('logo', readLogo),
    fact('colors', readColors),
    fact('photos', readPhotos),
    fact('voice', readVoice),
    fact('customers', readCustomers),
    fact('angles', readAngles),
    fact('rivals', async () => {
      const rows = await must(
        db
          .from('competitor_subscriptions')
          .select('id')
          .eq('tenant_id', tenantId)
          .eq('active', true)
          .limit(100)
      )
      return { following: rows?.length ?? 0 }
    }),
    fact('storeLine', async () => {
      const [embed, { popups }] = await Promise.all([
        readStoreEmbed(db, tenantId),
        popupFacts()
      ])
      const live = popups.filter((p) => p.status === 'published')
      const popupId = (live[0] ?? popups[0])?.id ?? null
      // Stores from before the one store line still run a popup's own line.
      const installed =
        !!embed?.installedSeenAt || live.some((p) => p.installed_seen_at)
      // The store is only heard from while a popup is live: silence counts
      // from its last visit or the newest go-live, whichever is later. A
      // popup's own line keeps no last visit, so it is never called silent.
      const heard = [embed?.lastSeenAt, ...live.map((p) => p.published_at)]
        .map((at) => (at ? Date.parse(at) : NaN))
        .filter(Number.isFinite)
      return {
        installed,
        lastSeenAt:
          embed?.installedSeenAt && live.length && heard.length
            ? new Date(Math.max(...heard)).toISOString()
            : null,
        popupId
      }
    }),
    fact('codes', async () => {
      const offers = await approvedCodesOrNull(db, tenantId)
      if (!offers)
        throw Object.assign(new Error('codes'), { code: 'codes_unread' })
      return { usable: offers.codes.length }
    }),
    fact('claude', readClaude)
  ])
  return {
    klaviyo: klaviyoFact,
    website,
    offerLimit,
    products,
    logo,
    colors,
    photos,
    voice,
    customers,
    angles,
    rivals,
    storeLine,
    codes,
    claude
  }
}

/** The needs list of one workspace, as every screen shows it. */
export async function readNeeds(
  db: Db,
  tenantId: string,
  options: ReadNeedsOptions = {}
): Promise<Need[]> {
  const now = options.now ?? Date.now()
  return evaluateNeeds(
    await readNeedFacts(db, tenantId, { ...options, now }),
    now
  )
}
