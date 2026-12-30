import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { logger } from '@/lib/logger'
import type { Database } from '@/lib/supabase/database.types'
import { readOwnImages } from '@/features/assets/read-images'
import { readCutouts, type CutoutsView } from '@/features/cutouts/store'
import { readPhotoTags } from '@/features/photo-tags/store'
import { photoCheck } from '@/features/photo-tags/tags'
import { listCatalog } from '@/features/onboarding/catalog/read'
import { readKlaviyoHistory } from '@/features/onboarding/history/read'
import {
  codeStanding,
  standingColumns,
  usableNow
} from '@/features/offers/source'
import { untyped } from '@/features/popups/data'
import { readOwnerLook } from '@/features/brand-look/choice'
import { readSiteColors } from '@/features/brand-look/site-colors'
import { brandOfferInventory } from './offers'
import { photoLibrary } from '@/features/onboarding/photo-library'
import {
  isHidden,
  readHiddenPhotos
} from '@/features/onboarding/site/hidden-photos'
import { emailPhotoUrl } from '@/features/onboarding/site/photos'
import type { SiteFont } from '@/features/onboarding/site/fonts'
import { hostOf } from '@/features/onboarding/suggested-competitors'
import {
  countedRows,
  emptyKnown,
  shownFacts,
  type FindingRow,
  type Known,
  type KnownImage
} from './known'

/**
 * UI-BRAND-4: reads everything GROS has saved about the brand for the
 * Brand page, with the member's own session (row rules decide). Each part
 * is read by itself: one that fails is named in `unread` and shown as
 * "could not be read", never as "nothing found". Logos, fonts and site
 * photos count only while they come from the workspace's current website;
 * a real store never shows the sample catalog.
 */
type Db = SupabaseClient<Database>

const hex = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const fontName = /^[\p{L}\p{N} '-]{1,60}$/u
const maxFindings = 500
const maxCodes = 50

const emptyCutouts: CutoutsView = { images: [], waiting: 0, failed: 0 }
const emptyKit = {
  revision: undefined as number | undefined,
  // Unread is not the same as none picked: nothing is asked then.
  main: undefined as string | null | undefined,
  site: [] as string[],
  colors: [] as string[],
  fonts: [] as string[]
}
const emptyFonts = {
  list: [] as Known['fonts'],
  choice: null as NonNullable<Known['fontChoice']> | null
}
const unique = (list: string[]) => [...new Set(list)]
const https = (url: string | null | undefined) =>
  url && url.startsWith('https://') ? url : null

function fontUse(roles: readonly string[]) {
  const heading = roles.includes('heading')
  const body = roles.includes('body')
  if (heading && body) return 'Headings and text'
  return heading ? 'Headings' : body ? 'Text' : 'On your website'
}

export async function readKnown(db: Db, tenantId: string): Promise<Known> {
  const unread: string[] = []
  /** One part's read: its fallback, and its name in `unread`, when it fails. */
  async function part<T, F = T>(
    name: string,
    fallback: F,
    read: () => Promise<T>
  ): Promise<T | F> {
    try {
      return await read()
    } catch (error) {
      unread.push(name)
      logger.warn('Brand page part unreadable', {
        part: name,
        code: String((error as { code?: unknown })?.code ?? 'unknown')
      })
      return fallback
    }
  }
  const one = async <R extends { data: unknown; error: unknown }>(
    query: PromiseLike<R>
  ): Promise<R['data']> => {
    const result = await query
    if (result.error) throw result.error
    return result.data
  }

  const base = await part('brand', null, async () => {
    const [profile, status] = await Promise.all([
      one(
        db
          .from('brand_profiles')
          .select('domain,synthetic')
          .eq('tenant_id', tenantId)
          .maybeSingle()
      ),
      one(
        db
          .from('catalog_status')
          .select('live,source,updated_at')
          .eq('tenant_id', tenantId)
          .maybeSingle()
      )
    ])
    return { profile, status }
  })
  if (!base) return { ...emptyKnown, unread: ['brand'] }
  const site = hostOf(base.profile?.domain ?? '')
  const sameSite = (domain: string | null | undefined) =>
    !!site && domain === site
  const live = base.status?.live === true

  const ownPromise = part('your images', [] as KnownImage[], () =>
    readOwnImages(db, tenantId)
  )
  // UI-BRAND-11: the photos the owner hid; they stay on the page, marked.
  const hiddenPromise = part('hidden photos', new Set<string>(), () =>
    readHiddenPhotos(db, tenantId)
  )
  const [
    logo,
    kit,
    fonts,
    catalog,
    sitePhotos,
    findings,
    offers,
    codes,
    cut,
    history,
    tags
  ] = await Promise.all([
    part('logo', emptyKnown.logo, async () => {
      // The generated types do not know the owner's own columns yet.
      const row = (await one(
        untyped(db)
          .from('brand_logos')
          .select('domain,on_light,on_dark,own_light,own_dark')
          .eq('tenant_id', tenantId)
          .maybeSingle()
      )) as Record<
        'domain' | 'on_light' | 'on_dark' | 'own_light' | 'own_dark',
        string | null
      > | null
      return row && sameSite(row.domain)
        ? {
            onLight: https(row.on_light),
            onDark: https(row.on_dark),
            ownLight: !!row.own_light,
            ownDark: !!row.own_dark
          }
        : emptyKnown.logo
    }),
    part('colors', emptyKit, async () => {
      const [row, own, found] = await Promise.all([
        one(
          db
            .from('brand_kits')
            .select('colors,fonts,revision')
            .eq('tenant_id', tenantId)
            .maybeSingle()
        ),
        readOwnerLook(db, tenantId),
        readSiteColors(db, tenantId)
      ])
      return {
        main: own.mainColor,
        site: found && sameSite(found.domain) ? found.colors : [],
        revision: row?.revision ?? 0,
        colors: unique((row?.colors ?? []).filter((c) => hex.test(c))),
        fonts: unique((row?.fonts ?? []).filter((f) => fontName.test(f)))
      }
    }),
    part('fonts', emptyFonts, async () => {
      const row = (await one(
        untyped(db)
          .from('brand_fonts')
          .select('domain,fonts,own_heading,own_body')
          .eq('tenant_id', tenantId)
          .maybeSingle()
      )) as {
        domain: string
        fonts: unknown
        own_heading: string | null
        own_body: string | null
      } | null
      if (!row || !sameSite(row.domain) || !Array.isArray(row.fonts))
        return emptyFonts
      const families = new Set<string>()
      const list = (row.fonts as unknown as SiteFont[])
        .filter(
          (f) =>
            typeof f?.family === 'string' &&
            !families.has(f.family) &&
            families.add(f.family)
        )
        .map((f) => ({ family: f.family, use: fontUse(f.roles ?? []) }))
      /** His font as the website names it now; null when it is gone. */
      const chosen = (name: string | null | undefined) =>
        list.find((f) => f.family.toLowerCase() === name?.toLowerCase())
          ?.family ?? null
      return {
        list,
        choice: {
          families: list.map((f) => f.family),
          heading: chosen(row.own_heading),
          body: chosen(row.own_body)
        }
      }
    }),
    part('products', [], async () =>
      base.status ? listCatalog(db, tenantId, { synthetic: !live }) : []
    ),
    part('photos', [], async () => {
      const set = await one(
        db
          .from('brand_photo_sets')
          .select('domain,run_id')
          .eq('tenant_id', tenantId)
          .maybeSingle()
      )
      if (!set || !sameSite(set.domain)) return []
      return (
        (await one(
          db
            .from('brand_photos')
            .select('url,kind,page,alt')
            .eq('tenant_id', tenantId)
            .eq('run_id', set.run_id)
            .order('position', { ascending: true })
            .limit(200)
        )) ?? []
      )
    }),
    part('findings', [], async () => {
      return (
        (await one(
          db
            .from('brand_findings')
            .select(
              'source,topic,statement,value,evidence,created_at,pass,confidence'
            )
            .eq('tenant_id', tenantId)
            .is('superseded_at', null)
            .order('confidence', { ascending: false })
            .order('id', { ascending: true })
            .limit(maxFindings)
        )) ?? []
      )
    }),
    part('offers', null, async () => {
      const row = await one(
        db
          .from('brand_offers')
          .select('max_discount_percent')
          .eq('tenant_id', tenantId)
          .maybeSingle()
      )
      return row?.max_discount_percent ?? null
    }),
    part('codes', [], async () => {
      const rows =
        (await one(
          db
            .from('discount_codes')
            // The generated types do not know the store's columns yet.
            .select(`code,${standingColumns}` as 'code,percent,expires_at')
            .eq('tenant_id', tenantId)
            .eq('status', 'active')
            .order('percent', { ascending: false })
            .limit(maxCodes)
        )) ?? []
      return rows.flatMap((c) => {
        const standing = codeStanding(c)
        return usableNow(standing)
          ? [
              {
                code: c.code,
                percent: c.percent,
                expiresAt: standing.expiresAt
              }
            ]
          : []
      })
    }),
    part('cut-outs', emptyCutouts, () => readCutouts(db, tenantId)),
    part('offer results', null, () => readKlaviyoHistory(db, tenantId)),
    // PHOTO-TAG-001: what GROS saw in each photo, and what is missing.
    part('photo tags', null, () => readPhotoTags(db, tenantId))
  ])

  const own = await ownPromise
  const hidden = await hiddenPromise
  const pushedCount = catalog.filter((p) => p.pushedFirst).length
  const library = photoLibrary(catalog, sitePhotos)
  const image = (p: { url: string; alt: string | null }): KnownImage => ({
    url: p.url,
    alt: p.alt,
    ...(isHidden(hidden, p.url) ? { hidden: true } : {})
  })
  const productPhotos = new Map(
    library
      .filter(({ kind }) => kind === 'product')
      .map((photo) => [photo.url, image(photo)])
  )
  const productTitles = new Map(catalog.map(({ id, title }) => [id, title]))
  for (const tag of tags ?? []) {
    const title = tag.product_id ? productTitles.get(tag.product_id) : undefined
    if (!title || (tag.source !== 'catalog' && tag.source !== 'gallery'))
      continue
    productPhotos.set(tag.url, {
      url: tag.url,
      alt: title,
      photoLabel: tag.catalog_label,
      photoCheckFailed: tag.state === 'failed'
    })
  }
  const rules = {
    catalogLive: live,
    synthetic: base.profile?.synthetic === true
  }
  const counted = shownFacts(findings as FindingRow[], rules)
  // Photos customers posted with a review (the finding's own address).
  const customer: KnownImage[] = []
  // Never one the library already holds (one picture, one tile).
  const seen = new Set(library.map((p) => p.url))
  for (const f of countedRows(findings, rules)) {
    if (f.topic !== 'customer_photo') continue
    const value = f.value as { url?: unknown; product?: unknown } | null
    const url = typeof value?.url === 'string' ? value.url : ''
    if (!emailPhotoUrl(url) || seen.has(url)) continue
    seen.add(url)
    customer.push(
      image({
        url,
        alt: typeof value?.product === 'string' ? value.product : null
      })
    )
  }

  return {
    logo,
    colors: kit.colors,
    colorsRevision: kit.revision,
    mainColor: kit.main,
    siteColors: kit.site,
    fontChoice: fonts.choice,
    fonts: fonts.list.length
      ? fonts.list
      : kit.fonts.map((family) => ({ family, use: 'From your brand kit' })),
    catalog: base.status
      ? {
          live,
          store: base.status.source === 'shopify',
          syncedAt: base.status.updated_at
        }
      : null,
    products: catalog.map((p) => ({
      id: p.id,
      title: p.title,
      url: p.url,
      // The table's small picture: any https address a browser shows.
      image: https(p.image),
      price: p.price,
      sold30: p.unitsSold30d,
      sold90: p.unitsSold90d,
      // His pushes took the first ranks; the table shows the sales rank.
      rank:
        p.pushedFirst || p.bestsellerRank === null
          ? null
          : p.bestsellerRank - pushedCount,
      stock: p.stock,
      newArrival: p.newArrival,
      hiddenReason: p.hiddenReason,
      ...(p.pushedFirst ? { pushedFirst: true } : {})
    })),
    images: {
      own,
      product: [...productPhotos.values()],
      lifestyle: library.filter((p) => p.kind === 'lifestyle').map(image),
      customer
    },
    cutouts: {
      images: cut.images.map((c) => ({
        url: c.url,
        alt: catalog.find((p) => p.id === c.productId)?.title ?? null
      })),
      waiting: cut.waiting,
      failed: cut.failed
    },
    facts: counted.filter((f) => f.topic !== 'customer_photo'),
    maxDiscount: offers,
    codes,
    offerInventory: brandOfferInventory(
      countedRows(findings, rules),
      history && (history.live || rules.synthetic) ? history : null
    ),
    photoCheck: tags ? photoCheck(tags) : null,
    unread
  }
}
