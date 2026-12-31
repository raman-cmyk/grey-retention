import 'server-only'
import { readOwnerLook, type OwnerLook } from '@/features/brand-look/choice'
import { readBrandTone } from '@/features/brand-tone/store'
import { toneWords, type Tone } from '@/features/brand-tone/tone'
import type { SupabaseClient } from '@supabase/supabase-js'
import { logger } from '@/lib/logger'
import { readBrandFooter } from '@/features/brand-footer/data'
import type { BrandFooter } from '@/features/brand-footer/render'
import { readEmailCutouts, type EmailCutout } from '@/features/cutouts/store'
import { isHidden, readHiddenPhotos } from './site/hidden-photos'
import { photoKey } from './site/photos'
import { brandFromKit } from '@/features/blocks/brand'
import { importable } from '@/features/klaviyo-push/html'
import {
  sampleStoreFrom,
  type Store,
  type StoreSource
} from '@/features/email-build/ports'
import {
  correctedFacts,
  listCorrections,
  ownerTokens,
  type Correction
} from '@/features/onboarding/brand-book-corrections'
import { brandTokens } from '@/features/onboarding/brand-tokens'
import {
  givenTokens,
  resolveTokens,
  type SiteTokens
} from '@/features/design-engine/tokens'
import { copyFacts, trueFacts } from '@/features/onboarding/brand-facts'
import {
  catalogPriceCheck,
  withSanePrices
} from '@/features/onboarding/catalog/price-check'
import {
  assemblyProducts,
  listCatalog,
  type CatalogEntry
} from '@/features/onboarding/catalog/read'
import { withClaimsSafety } from '@/features/onboarding/claims-safety'
import { customerWords } from '@/features/onboarding/customer-words'
import { z } from 'zod'
import { pastSubjects } from '@/features/email-build/subject-traits'
import { neverWordsForCopy } from '@/features/copy-qa/never-words'
import { readOwnerRules } from '@/features/brand-rules/store'
import type { OwnerRule } from '@/features/brand-rules/words'
import { readNeverWords } from '@/features/copy-qa/never-words-store'
import {
  writerExamples,
  type OwnerExamples
} from '@/features/brand-data/examples'
import { readEmailExamples } from '@/features/brand-data/examples-store'
import type { DesignPreferences } from '@/features/brand-data/design'
import { readDesignPreferences } from '@/features/brand-data/design-store'
import { readSetupChoices, type LetterChoice } from './choices'
import { founderVoice } from '@/features/letter/voice/profile'
import { writingStyle } from '@/features/copy-styles/writer'
import {
  readVoiceSamples,
  type VoiceSample
} from '@/features/letter/voice/samples'
import {
  sentEmail,
  type HistorySnapshot
} from '@/features/onboarding/history/facts'
import { brandFonts, type BrandFont } from '@/features/onboarding/brand-fonts'
import { listFindings, type Finding } from '@/features/onboarding/findings'
import {
  storeMaterial,
  type SitePhotoRow
} from '@/features/onboarding/store-material'
import { industryFrom } from '@/features/onboarding/strategy-data'
import { workspaceTimezone } from '@/features/strategy/offers'
import type { Industry } from '@/features/intelligence/taxonomy'
import type { Database } from '@/lib/supabase/database.types'

/**
 * The store "Create email" builds from (ONB-057b part 2): the store its
 * plan was made from (`storeForPlan`). A plan made from the sample builds
 * on the sample store (marked sample: never pushed to a real account); a
 * plan made from the workspace's own data builds on its own store:
 *
 * - Products: the catalog's featurable ones with a photo, only the fake
 *   Klaviyo's while it was read fake and never once it is read live, and
 *   without prices the check doubts (ONB-063: none when the catalog is on
 *   another scale from the website). A store with none left has none: it
 *   never gets the sample's.
 * - Brand: the brand kit's colours and fonts, the brand's name and site,
 *   and its logos for light and dark sections when the Site reader kept
 *   them from this same website (ONB-060b; none: the name is shown).
 * - Facts: only what every source agrees on (ONB-106a), the owner's own
 *   corrections on top (ONB-058), and the industry's risky claims banned
 *   (ONB-062). Anything unknown stays unknown, so copy QA refuses it.
 * - Industry: from what the brand sells, as the owner corrected it.
 * - Customer words: the reviews' own phrases, checked like copy (ONB-061).
 * - Material for its blocks (REL-ONB2, `storeMaterial`): its quotable
 *   reviews, a lifestyle photo the Site reader kept, the founder's own
 *   note from its About page and the photos its customers posted with
 *   their reviews (both read with its findings, by `tenant_id`), only
 *   from this same website, checked like copy; none without any.
 *
 * It is `sample` while the catalog was read from the fake Klaviyo. A
 * paused read (Klaviyo refused the key) keeps the last read's products. A
 * read that fails throws (the step is tried again); it never turns the
 * workspace's own store into the sample.
 */

type Db = SupabaseClient<Database>

export type OwnStoreParts = {
  brandName: string
  domain: string
  kit: { colors: string[]; fonts: string[] } | null
  /** `brand_logos`: the site they were read from and the two pictures. */
  logos?: {
    domain: string
    onLight: string | null
    onDark: string | null
  } | null
  timezone: string
  /** The footer the owner chose; null before he chose one. */
  footer?: BrandFooter | null
  /** `catalog_status`: whether it was read live, and its currency. */
  status: { live: boolean; currency: string | null }
  catalog: readonly CatalogEntry[]
  findings: readonly Finding[]
  corrections: readonly Correction[]
  /**
   * PIC-26 part 2: the Klaviyo history the store's emails were read into
   * (ONB-103), when it was read from the same account as the catalog.
   */
  history?: Pick<HistorySnapshot, 'sent'> | null
  /**
   * PIC-23 part 3b: the owner's own words the history read kept, when the
   * history was read from the same account as the catalog.
   */
  voice?: readonly VoiceSample[] | null
  /**
   * PIC-29 part 2c: the phrases this brand never uses, learned from the
   * owner's edits, when the history was read from the same account.
   */
  neverWords?: readonly string[] | null
  /**
   * BDI-002: the emails the owner marked, already only those of the
   * history the writers read (same account).
   */
  ownerExamples?: OwnerExamples | null
  /** BDI-003: the owner's design preferences; null or missing: GROS chooses. */
  design?: DesignPreferences | null
  /** ONB-NEW-001: how his text emails read; null or missing: as before. */
  letter?: LetterChoice | null
  /**
   * IMG-CUT-002: the products GROS cut out of their photos (a real store's
   * only); null or missing: every product shows its photo.
   */
  cutouts?: readonly EmailCutout[] | null
  /**
   * REL-ONB2 part c: the lifestyle photos the Site reader kept (ONB-059b,
   * `brand_photos`) and the website they were read from.
   */
  sitePhotos?: { domain: string; photos: readonly SitePhotoRow[] } | null
  /**
   * Pick #3: the brand's web fonts the Site reader kept (`brandFonts`,
   * already only from the workspace's current website), heading first.
   */
  fonts?: readonly BrandFont[] | null
  /**
   * PICK-006: the design tokens the Site reader kept (`brandTokens`,
   * already only from the workspace's current website).
   */
  tokens?: SiteTokens | null
  /** UI-BRAND-6: the owner's own main color and font for text. */
  look?: OwnerLook | null
  /** BRAND-RULES-001: the owner's own do's and don'ts, his hard rules. */
  ownerRules?: readonly OwnerRule[]
  /** UI-BRAND-12: the owner's tone sliders; null or none set: nothing said. */
  tone?: Tone | null
  /** COPY-STYLE-001: his approved words on how his emails sound. */
  ownVoice?: string | null
}

/**
 * REL-ONB2 part c: the lifestyle photos of the kept set (in page order)
 * and the website it was read from; null when no set was kept.
 */
async function siteLifestylePhotos(
  db: Db,
  tenantId: string
): Promise<OwnStoreParts['sitePhotos']> {
  const set = await db
    .from('brand_photo_sets')
    .select('domain,run_id')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (set.error) throw set.error
  if (!set.data) return null
  // The set's own photos only, never another read's.
  const photos = await db
    .from('brand_photos')
    .select('url,kind,alt,source')
    .eq('tenant_id', tenantId)
    .eq('run_id', set.data.run_id)
    .eq('kind', 'lifestyle')
    .order('position', { ascending: true })
    .limit(50)
  if (photos.error) throw photos.error
  return { domain: set.data.domain, photos: photos.data ?? [] }
}

/**
 * PIC-26 part 2: only the sent emails of the stored Klaviyo history
 * (never the whole snapshot), and whether they came from the live
 * account; null when there is none or it is of a shape this version does
 * not know.
 */
async function historySent(
  db: Db,
  tenantId: string
): Promise<{ live: boolean; sent: HistorySnapshot['sent'] } | null> {
  const { data, error } = await db
    .from('klaviyo_history')
    .select('live,sent:snapshot->sent')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  const row = data as unknown as { live: boolean; sent: unknown }
  const sent = z.array(sentEmail).max(300).safeParse(row.sent)
  return sent.success ? { live: row.live === true, sent: sent.data } : null
}

const hostname =
  /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

/**
 * The industry from what the brand sells, as the owner corrected it: the
 * planner's own rule (`industryFrom`, ONB-057c), on findings already
 * kept for this store.
 */
export const correctedIndustry = (
  findings: readonly Finding[],
  corrections: readonly Correction[]
): Industry => industryFrom(findings, { corrections }).key

/** A kept logo an email can show (Klaviyo imports it), else none. */
const emailLogo = (url: string | null | undefined) =>
  url && importable(url) ? url : undefined

/** The store, from its parts. Pure, for tests. */
export function storeFrom(parts: OwnStoreParts): Store {
  // A live workspace never counts what the sample rules found.
  const live =
    parts.status.live || parts.findings.some((f) => f.pass !== 'sample')
  const findings = live
    ? parts.findings.filter((f) => f.pass !== 'sample')
    : parts.findings
  const industry = correctedIndustry(findings, parts.corrections)
  const check = catalogPriceCheck(parts.catalog, findings, {
    currency: parts.status.currency
  })
  // IMG-CUT-002: a real store's products carry their cut-out; a sample
  // catalog never does.
  const cut = new Map(
    (parts.status.live ? (parts.cutouts ?? []) : []).map((c) => [
      c.productId,
      c
    ])
  )
  const products = assemblyProducts(withSanePrices(parts.catalog, check)).map(
    (p) => {
      const c = cut.get(p.id)
      // Only the cut-out of the photo the product shows today.
      return c && c.sourceKey === photoKey(p.image)
        ? {
            ...p,
            cutout: { image: c.image, width: c.width, height: c.height }
          }
        : p
    }
  )
  const known = withClaimsSafety(
    correctedFacts(
      copyFacts(trueFacts(findings, { live, currency: parts.status.currency })),
      parts.corrections
    ),
    industry
  )
  // BRAND-RULES-001: the exact words he bans are refused by code, first in
  // the list, next to the brand's own banned phrases.
  const ownerRules = parts.ownerRules ?? []
  const facts = {
    ...known,
    bannedPhrases: [
      ...new Set([
        // Both apostrophes: an email may be written with either.
        ...ownerRules.flatMap((r) =>
          r.words.flatMap((w) => [w, w.replaceAll("'", '’')])
        ),
        ...known.bannedPhrases
      ])
    ].slice(0, 200)
  }
  const style = writingStyle(parts.ownVoice)
  const name = parts.brandName.trim()
  const domain = parts.domain.trim().toLowerCase()
  // Logos read from another website (the owner changed it) are not his.
  const logos =
    parts.logos &&
    parts.logos.domain === domain.replace(/^www\./, '') &&
    hostname.test(domain)
      ? parts.logos
      : null
  // REL-ONB2: only from this website (the owner may have changed it).
  const host = domain.replace(/^www\./, '')
  const confirmed = hostname.test(domain)
    ? storeMaterial({
        brandName: name,
        host,
        live,
        findings,
        facts,
        productNames: products.map((p) => p.title),
        catalogImages: parts.catalog.flatMap((p) => (p.image ? [p.image] : [])),
        photos:
          parts.sitePhotos?.domain.toLowerCase().replace(/^www\./, '') === host
            ? parts.sitePhotos.photos
            : []
      })
    : undefined
  // PICK-006: the owner's tokens over the site's over the defaults.
  const tokens = resolveTokens({
    site: parts.tokens,
    owner: ownerTokens(parts.corrections)
  })
  return {
    sample: !parts.status.live,
    brand: {
      ...brandFromKit({
        name,
        site: hostname.test(domain) ? `https://${domain}` : '',
        colors: parts.kit?.colors ?? [],
        fonts: parts.kit?.fonts ?? [],
        logo: emailLogo(logos?.onLight),
        logoOnDark: emailLogo(logos?.onDark),
        own: parts.look
      }),
      tokens: givenTokens(tokens),
      // BDI-003: how the main photo sits, when the owner chose.
      ...(parts.design && parts.design.photos !== 'auto'
        ? { photos: parts.design.photos }
        : {}),
      ...(parts.footer ? { footer: parts.footer } : {})
    },
    tokens,
    industry,
    timezone: parts.timezone,
    products,
    facts,
    customerWords: customerWords(findings, {
      facts,
      live,
      names: [name, ...products.map((p) => p.title)].filter(Boolean)
    }).map((p) => p.phrase),
    ...(parts.history ? { pastSubjects: pastSubjects(parts.history) } : {}),
    ...(confirmed ? { confirmed } : {}),
    ...voiceOf(parts.voice, [name, ...products.map((p) => p.title)]),
    ...neverWordsOf(parts.neverWords, facts),
    ...(ownerRules.length ? { ownerRules: [...ownerRules] } : {}),
    ...(toneWords(parts.tone) ? { tone: toneWords(parts.tone)! } : {}),
    ...(parts.ownerExamples ? { ownerExamples: parts.ownerExamples } : {}),
    ...(parts.design ? { design: parts.design } : {}),
    ...(parts.letter ? { letter: parts.letter } : {}),
    ...(style ? { writingStyle: style } : {}),
    // Pick #3: the website's own fonts (`brandFonts` keeps only those of a
    // live read of the current website; the sample store has none).
    ...(parts.fonts?.length
      ? {
          fonts: parts.fonts.map((f) => ({
            family: f.family,
            roles: [...f.roles],
            faces: [...f.faces]
          }))
        }
      : {})
  }
}

/** The founder's voice, its examples free to name the store's own words. */
const voiceOf = (
  samples: readonly VoiceSample[] | null | undefined,
  own: readonly string[]
) => {
  const voice = samples?.length ? founderVoice(samples, own) : null
  return voice ? { founderVoice: voice } : {}
}

/**
 * PIC-29 part 2c: the learned phrases the writers avoid, apart from the
 * brand's banned phrases (copy QA never checks them): each once, none the
 * brand already bans.
 */
function neverWordsOf(
  learned: readonly string[] | null | undefined,
  facts: { bannedPhrases: readonly string[] }
): { neverWords?: string[] } {
  const banned = new Set(
    facts.bannedPhrases.map((p) => p.trim().toLowerCase().replace(/’/g, "'"))
  )
  const words = neverWordsForCopy(learned ?? []).filter(
    (p) => !banned.has(p.toLowerCase().replace(/’/g, "'"))
  )
  return words.length ? { neverWords: words } : {}
}

/** Which store a plan was made from (`strategy_runs.plan`). */
export type PlanStore = { own: boolean; sample: boolean }

/**
 * The store the email's plan was made from. A plan saved before the flags,
 * or not found, counts as made from the sample store. Throws on a failed
 * read.
 */
export async function planStore(
  db: Db,
  job: { tenant_id: string; run_id: string }
): Promise<PlanStore> {
  const { data, error } = await db
    .from('strategy_runs')
    .select('own:plan->own,sample:plan->sample')
    .eq('tenant_id', job.tenant_id)
    .eq('id', job.run_id)
    .maybeSingle()
  if (error) throw error
  return { own: data?.own === true, sample: data?.sample !== false }
}

/** The store to build from: the one the plan was made from. */
export const storeForPlan = (
  db: Db,
  plan: PlanStore,
  start: string
): StoreSource => (plan.own ? ownStoreSource(db) : sampleStoreFrom(start))

/**
 * The workspace's own store. Reads with the worker's client. A workspace
 * whose catalog was never read has none: `plan_store_changed` (planning
 * again makes a plan from the sample store).
 */
export function ownStoreSource(db: Db): StoreSource {
  return {
    async read(tenantId, { keep } = {}) {
      // The catalog's state first: no other read until there is a store.
      const status = await db
        .from('catalog_status')
        .select('live,currency')
        .eq('tenant_id', tenantId)
        .maybeSingle()
      if (status.error) throw status.error
      if (!status.data)
        throw Object.assign(new Error('plan_store_changed'), {
          code: 'plan_store_changed'
        })
      const { live, currency } = status.data
      const [
        timezone,
        catalog,
        findings,
        corrections,
        profile,
        kit,
        logos,
        history,
        voice,
        neverWords,
        examples,
        sitePhotos,
        fonts,
        tokens,
        design,
        footer,
        cutouts,
        look,
        letter,
        tone,
        ownerRules
      ] = await Promise.all([
        workspaceTimezone(db, tenantId),
        listCatalog(db, tenantId, {
          featurableOnly: true,
          synthetic: !live,
          keep
        }),
        listFindings(db, tenantId),
        listCorrections(db, tenantId),
        db
          .from('brand_profiles')
          .select('brand_name,domain,voice,revision,approved_revision')
          .eq('tenant_id', tenantId)
          .maybeSingle(),
        db
          .from('brand_kits')
          .select('colors,fonts')
          .eq('tenant_id', tenantId)
          .maybeSingle(),
        db
          .from('brand_logos')
          .select('domain,on_light,on_dark')
          .eq('tenant_id', tenantId)
          .maybeSingle(),
        // PIC-26 part 2: optional; without it the lab uses rules of thumb.
        historySent(db, tenantId).catch((error: unknown) => {
          logger.warn('Klaviyo history unreadable', {
            code: String((error as { code?: unknown })?.code ?? 'unknown')
          })
          return null
        }),
        // PIC-23 part 3b: optional; without it the letter has no voice.
        readVoiceSamples(db, tenantId).catch((error: unknown) => {
          logger.warn('Voice samples unreadable', {
            code: String((error as { code?: unknown })?.code ?? 'unknown')
          })
          return null
        }),
        // PIC-29 part 2c: optional; without it the writers avoid no more.
        readNeverWords(db, tenantId).catch((error: unknown) => {
          logger.warn('Never words unreadable', {
            code: String((error as { code?: unknown })?.code ?? 'unknown')
          })
          return null
        }),
        // BDI-002: optional; without them the writers use no examples.
        readEmailExamples(db, tenantId).catch((error: unknown) => {
          logger.warn('Example emails unreadable', {
            code: String((error as { code?: unknown })?.code ?? 'unknown')
          })
          return null
        }),
        // REL-ONB2 part c: optional; without them no photo hero.
        siteLifestylePhotos(db, tenantId).catch((error: unknown) => {
          logger.warn('Lifestyle photos unreadable for the email', {
            code: String((error as { code?: unknown })?.code ?? 'unknown')
          })
          return null
        }),
        // Pick #3: optional; without them the brand kit's font is used.
        brandFonts(db, tenantId).catch((error: unknown) => {
          logger.warn('Brand fonts unreadable for the email', {
            code: String((error as { code?: unknown })?.code ?? 'unknown')
          })
          return null
        }),
        // PICK-006: optional; without them the defaults (the blocks' look).
        brandTokens(db, tenantId).catch((error: unknown) => {
          logger.warn('Brand tokens unreadable for the email', {
            code: String((error as { code?: unknown })?.code ?? 'unknown')
          })
          return null
        }),
        // BDI-003: optional; without them GROS chooses, as before.
        readDesignPreferences(db, tenantId)
          .then((d) => (d.saved ? d.prefs : null))
          .catch((error: unknown) => {
            logger.warn('Design preferences unreadable for the email', {
              code: String((error as { code?: unknown })?.code ?? 'unknown')
            })
            return null
          }),
        // GROS-FOOTER-001: without it the text footer.
        readBrandFooter(db, tenantId).catch((error: unknown) => {
          logger.warn('Email footer unreadable', {
            code: String((error as { code?: unknown })?.code ?? 'unknown')
          })
          return null
        }),
        // IMG-CUT-002: optional; without them every product shows its photo.
        live
          ? readEmailCutouts(db, tenantId).catch((error: unknown) => {
              logger.warn('Cut-outs unreadable for the email', {
                code: String((error as { code?: unknown })?.code ?? 'unknown')
              })
              return null
            })
          : null,
        // UI-BRAND-6: optional; without it the roles are worked out.
        readOwnerLook(db, tenantId).catch((error: unknown) => {
          logger.warn('Owner look unreadable', {
            code: String((error as { code?: unknown })?.code ?? 'unknown')
          })
          return null
        }),
        // ONB-NEW-001: optional; without it letters read as before.
        readSetupChoices(db, tenantId)
          .then((c) => c.letter)
          .catch((error: unknown) => {
            logger.warn('Text email choices unreadable for the email', {
              code: String((error as { code?: unknown })?.code ?? 'unknown')
            })
            return null
          }),
        // UI-BRAND-12: optional; without it the writing style decides alone.
        readBrandTone(db, tenantId).catch((error: unknown) => {
          logger.warn('Brand tone unreadable for the email', {
            code: String((error as { code?: unknown })?.code ?? 'unknown')
          })
          return null
        }),
        // BRAND-RULES-001: never optional. An email made without the
        // owner's hard rules could break one, so a failed read throws and
        // the step is tried again.
        readOwnerRules(db, tenantId)
      ])
      if (profile.error) throw profile.error
      if (kit.error) throw kit.error
      // UI-BRAND-11: a photo the owner hid is never in an email. When his
      // choices cannot be read, no site or customer photo is used at all.
      const hidden = await readHiddenPhotos(db, tenantId).catch(
        (error: unknown) => {
          logger.warn('Hidden photos unreadable for the email', {
            code: String((error as { code?: unknown })?.code ?? 'unknown')
          })
          return null
        }
      )
      const shownFindings = findings.filter((f) => {
        if (f.topic !== 'customer_photo') return true
        const url = (f.value as { url?: unknown } | null)?.url
        return !!hidden && typeof url === 'string' && !isHidden(hidden, url)
      })
      const shownSitePhotos =
        sitePhotos && hidden
          ? {
              domain: sitePhotos.domain,
              photos: sitePhotos.photos.filter((p) => !isHidden(hidden, p.url))
            }
          : null
      // The logos are optional: without them the email shows the name.
      if (logos.error)
        logger.warn('Brand logos unreadable', { code: logos.error.code })
      return storeFrom({
        brandName: profile.data?.brand_name ?? '',
        domain: profile.data?.domain ?? '',
        kit: kit.data,
        look,
        ownerRules,
        // Only the version he approved, as in the Brand book.
        ownVoice:
          profile.data &&
          profile.data.approved_revision !== null &&
          profile.data.approved_revision === profile.data.revision
            ? profile.data.voice
            : null,
        logos:
          logos.error || !logos.data
            ? null
            : {
                domain: logos.data.domain,
                onLight: logos.data.on_light,
                onDark: logos.data.on_dark
              },
        timezone,
        status: { live, currency },
        catalog,
        findings: shownFindings,
        corrections,
        // The history of the same account as the catalog (a live store
        // never learns from the sample account's emails).
        history: history && history.live === live ? history : null,
        // The owner's words are the history read's: of the same account,
        // and only of the emails that history holds (a sample kept from an
        // earlier read, or another account's, is never the voice).
        voice:
          history && history.live === live && voice
            ? (() => {
                const sent = new Set(history.sent.map((e) => e.id))
                return voice.filter((s) => sent.has(s.messageId))
              })()
            : null,
        // Learned by the history read: of the same kind of account only.
        neverWords:
          history && history.live === live && neverWords
            ? neverWords.never.map((w) => w.phrase)
            : null,
        // The owner's marks on emails of that same history only.
        ownerExamples:
          history && history.live === live && examples
            ? writerExamples(examples, new Set(history.sent.map((e) => e.id)))
            : null,
        sitePhotos: shownSitePhotos,
        fonts,
        tokens,
        design,
        letter,
        tone,
        footer,
        cutouts
      })
    }
  }
}
