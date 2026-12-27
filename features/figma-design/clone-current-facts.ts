import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { ownStoreSource } from '@/features/onboarding/store-source'
import { SupabaseOfferSource } from '@/features/offers/source'
import type { CloneTenantConfig } from './clone-v2'
import type { FigmaJob } from './jobs'
import type { CloneGateFacts } from './clone-plan-gates'
import { imageDigest } from './clone-quality'
import { brandArchiveSchema } from './archive'
import { isNonProduct } from '@/features/onboarding/catalog/non-product'
export async function currentCloneFacts(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  config: CloneTenantConfig
) {
  const [store, offers] = await Promise.all([
    ownStoreSource(db).read(job.tenant_id),
    new SupabaseOfferSource(db).offers(job.tenant_id)
  ])
  if (store.sample || !offers)
    throw Error('clone_current_brand_facts_unavailable')
  const products = []
  for (let from = 0; ; from += 500) {
    const r = await db
      .from('products')
      .select(
        'id,title,image_url,url,price_minor,compare_at_minor,currency,featurable,retired_at'
      )
      .eq('tenant_id', job.tenant_id)
      .order('id')
      .range(from, from + 499)
    if (r.error || !r.data) throw Error('clone_current_catalog_unavailable')
    products.push(...r.data)
    if (r.data.length < 500) break
  }
  const requested =
      config.offerCode ??
      z
        .object({
          exactInputs: z.object({
            rules: z.object({
              offer: z.object({ code: z.string() }).nullable().optional()
            })
          })
        })
        .safeParse(job.request).data?.exactInputs.rules.offer?.code,
    codes = offers.codes.filter(
      (c) => c.percent <= (offers.maxDiscountPercent ?? 0)
    ),
    selected = requested
      ? codes.find((c) => c.code.toLowerCase() === requested.toLowerCase())
      : codes.length === 1
        ? codes[0]
        : null
  if ((requested && !selected) || (!selected && codes.length > 1))
    throw Error('clone_approved_offer_unavailable')
  const original = z
      .object({ referenceImage: z.object({ base64: z.string() }) })
      .parse(job.request),
    archive = brandArchiveSchema.parse(job.request.archive)
  const facts: CloneGateFacts = {
    tenantId: job.tenant_id,
    products: products.map((p) => ({
      id: p.id,
      title: p.title,
      priceMinor: p.price_minor,
      compareAtMinor: p.compare_at_minor ?? null,
      active: !p.retired_at && p.featurable !== false
    })),
    offer: selected
      ? {
          percent: selected.percent,
          code: selected.code,
          productIds: null,
          automatic: false
        }
      : null,
    approvedClaims: store.facts.approvedClaims,
    categories: config.categories,
    evidence:
      config.references[
        imageDigest(Buffer.from(original.referenceImage.base64, 'base64'))
      ] ?? null
  }
  const socialUrls: string[] = []
  const visit = (value: unknown) => {
    if (typeof value === 'string') {
      for (const match of value.matchAll(
        /https:\/\/(?:www\.)?(?:instagram\.com|facebook\.com|pinterest\.com|tiktok\.com|youtube\.com|x\.com|twitter\.com)\/[\w@./-]+/g
      ))
        socialUrls.push(match[0])
    } else if (Array.isArray(value)) value.forEach(visit)
    else if (value && typeof value === 'object')
      Object.values(value).forEach(visit)
  }
  visit(archive.knowledge.profile)
  visit(archive.knowledge.profileSections)
  return {
    // The facts check a plan already made, so they hold the whole catalog;
    // the products are what a new plan may feature: no add-ons (ONB-202).
    facts,
    products: products.filter(
      (p) => !p.retired_at && p.featurable !== false && !isNonProduct(p)
    ),
    brand: store.brand,
    approvedClaims: store.facts.approvedClaims,
    socialUrls: [...new Set(socialUrls)]
  }
}
