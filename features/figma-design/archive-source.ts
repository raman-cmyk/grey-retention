import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { brandArchiveSchema, type BrandArchive } from './archive'
import {
  cutouts,
  cutoutBucket,
  emailCutoutLinkSeconds
} from '@/features/cutouts/store'
import { isNonProduct } from '@/features/onboarding/catalog/non-product'

/** Explicit projection of design context. Never copies customer profiles, orders, contacts or credentials. */
export async function readBrandArchive(
  db: SupabaseClient<Database>,
  context: ClientRequestContext
) {
  if (!['owner', 'admin'].includes(context.tenantRole))
    throw new Error('brand_editor_required')
  const tenant = context.tenantId
  const [
    profile,
    kit,
    logos,
    fonts,
    tokens,
    preferences,
    sections,
    corrections,
    guidelines,
    findings,
    offers
  ] = await Promise.all([
    db
      .from('brand_profiles')
      .select(
        'brand_name,domain,positioning,voice,prohibitions,revision,approved_revision'
      )
      .eq('tenant_id', tenant)
      .maybeSingle(),
    db
      .from('brand_kits')
      .select('colors,fonts,source_text,revision')
      .eq('tenant_id', tenant)
      .maybeSingle(),
    db
      .from('brand_logos')
      .select('on_light,on_dark,domain')
      .eq('tenant_id', tenant)
      .maybeSingle(),
    db
      .from('brand_fonts')
      .select('fonts,domain,read_at')
      .eq('tenant_id', tenant)
      .maybeSingle(),
    db.from('brand_tokens').select('*').eq('tenant_id', tenant).maybeSingle(),
    db
      .from('brand_design_preferences')
      .select('*')
      .eq('tenant_id', tenant)
      .maybeSingle(),
    db
      .from('brand_profile_sections')
      .select('section,content,locked,source,revision')
      .eq('tenant_id', tenant),
    db.from('brand_book_corrections').select('*').eq('tenant_id', tenant),
    db
      .from('brand_guideline_files')
      .select('id,name,pages,sha256')
      .eq('tenant_id', tenant),
    db.from('brand_findings').select('*').eq('tenant_id', tenant),
    db.from('brand_offers').select('*').eq('tenant_id', tenant)
  ])
  for (const r of [
    profile,
    kit,
    logos,
    fonts,
    tokens,
    preferences,
    sections,
    corrections,
    guidelines,
    findings,
    offers
  ])
    if (r.error) throw r.error
  if (!profile.data?.brand_name) throw new Error('real_brand_required')
  // Page through complete image catalogs; no 500-row or featured-product truncation.
  const products = []
  const photos = []
  for (let from = 0; ; from += 500) {
    const r = await db
      .from('products')
      .select(
        'id,title,image_url,url,price_minor,compare_at_minor,currency,featurable,retired_at'
      )
      .eq('tenant_id', tenant)
      .order('id')
      .range(from, from + 499)
    if (r.error) throw r.error
    // An add-on (ONB-202) stays in the archive, but no design may use it.
    products.push(
      ...r.data.map((p) => (isNonProduct(p) ? { ...p, featurable: false } : p))
    )
    if (r.data.length < 500) break
  }
  for (let from = 0; ; from += 500) {
    const r = await db
      .from('brand_photos')
      .select('id,url,kind,alt,page,source,position')
      .eq('tenant_id', tenant)
      .order('id')
      .range(from, from + 499)
    if (r.error) throw r.error
    photos.push(...r.data)
    if (r.data.length < 500) break
  }
  const assets: BrandArchive['assets'] = [
    ...(['on_light', 'on_dark'] as const).flatMap((kind) =>
      logos.data?.[kind]
        ? [
            {
              id: 'logo-' + kind,
              kind: 'logo' as const,
              label: kind,
              url: logos.data[kind]!,
              active: true,
              details: {}
            }
          ]
        : []
    ),
    ...products
      .filter((p) => p.image_url)
      .map((p) => ({
        id: p.id,
        kind: 'product' as const,
        label: p.title,
        url: p.image_url!,
        active: !p.retired_at && !isNonProduct(p),
        details: { featurable: p.featurable }
      })),
    ...photos.map((p) => ({
      id: p.id,
      kind: 'brand_photo' as const,
      label: p.alt || p.kind,
      url: p.url,
      active: true,
      details: { source: p.source, kind: p.kind, page: p.page }
    }))
  ]
  // Keep all finished cutouts, including non-featured/older catalog assets.
  // Signed storage URLs are image delivery links, never provider credentials.
  const finished = []
  for (let from = 0; ; from += 500) {
    const r = await cutouts(db)
      .from('product_cutouts')
      .select('id,product_id,source_url,path,width,height')
      .eq('tenant_id', tenant)
      .eq('state', 'done')
      .not('path', 'is', null)
      .order('id')
      .range(from, from + 499)
    if (r.error) throw r.error
    finished.push(...r.data)
    if (r.data.length) {
      const signed = await db.storage.from(cutoutBucket).createSignedUrls(
        r.data.flatMap((c) => (c.path ? [c.path] : [])),
        emailCutoutLinkSeconds
      )
      if (signed.error) throw signed.error
      for (const c of r.data) {
        const product = products.find((p) => p.id === c.product_id)
        const image = signed.data?.find((s) => s.path === c.path)
        if (!image?.signedUrl || image.error)
          throw new Error('brand_cutout_unavailable')
        assets.push({
          id: c.id,
          kind: 'cutout',
          label: product?.title ?? 'Product cutout',
          url: image.signedUrl,
          active: !product || !isNonProduct(product),
          details: {
            source: c.source_url,
            productId: c.product_id,
            width: c.width,
            height: c.height
          }
        })
      }
    }
    if (r.data.length < 500) break
  }
  return brandArchiveSchema.parse({
    tenantId: tenant,
    name: profile.data.brand_name,
    assets,
    knowledge: {
      profile: profile.data,
      kit: kit.data,
      fonts: fonts.data,
      tokens: tokens.data,
      designPreferences: preferences.data,
      profileSections: sections.data,
      ownerCorrections: corrections.data,
      guidelineFiles: guidelines.data,
      catalog: products,
      cutouts: finished,
      findings: findings.data,
      offers: offers.data
    }
  })
}
