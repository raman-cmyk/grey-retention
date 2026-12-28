import 'server-only'
import { readOwnerLook } from '@/features/brand-look/choice'
import { logger } from '@/lib/logger'
import type { SupabaseClient } from '@supabase/supabase-js'
import { brandFromKit, type BlockBrand } from '@/features/blocks/brand'
import { readBrandSocials } from '@/features/client-design/brand-kit'
import { importable } from '@/features/klaviyo-push/html'
import { siteDomain } from '@/features/onboarding/flow-model'
import { untyped } from '@/features/popups/data'
import type { Database } from '@/lib/supabase/database.types'
import { isFooterStyle, type BrandFooter, type FooterStyle } from './render'

type Db = SupabaseClient<Database>

/** The footer the owner chose; null before he chose one. */
export async function readFooterStyle(
  db: Db,
  tenantId: string
): Promise<FooterStyle | null> {
  const saved = await untyped(db)
    .from('brand_footers')
    .select('style')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (saved.error) throw new Error('The email footer could not be read.')
  const style = (saved.data as { style?: unknown } | null)?.style
  return isFooterStyle(style) ? style : null
}

/** The chosen footer with its profile links; null before he chose one. */
export async function readBrandFooter(
  db: Db,
  tenantId: string
): Promise<BrandFooter | null> {
  const [style, socials] = await Promise.all([
    readFooterStyle(db, tenantId),
    readBrandSocials(db, tenantId)
  ])
  return (
    style && {
      style,
      socials: socials.map(({ platform, url }) => ({ platform, url }))
    }
  )
}

export type FooterBrandView = {
  brand: BlockBrand
  style: FooterStyle | null
  socials: BrandFooter['socials']
}

/** What a footer needs, read without the catalog. Setup draws its previews
 * with it, and a Claude design gets its footer even when Klaviyo is away. */
export async function readFooterBrand(
  db: Db,
  tenantId: string
): Promise<FooterBrandView> {
  const [profile, kit, logos, style, socials, ownLook] = await Promise.all([
    db
      .from('brand_profiles')
      .select('brand_name,domain')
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
    readFooterStyle(db, tenantId),
    readBrandSocials(db, tenantId),
    // Optional: without it the roles are worked out, as before.
    readOwnerLook(db, tenantId).catch((error: unknown) => {
      logger.warn('Owner look unreadable', {
        code: String((error as { code?: unknown })?.code ?? 'unknown')
      })
      return null
    })
  ])
  if (profile.error || kit.error || logos.error)
    throw new Error('The brand could not be read.')
  const site = siteDomain(profile.data?.domain)
  // A logo read from an earlier website is not this brand's logo.
  const own =
    site && siteDomain(logos.data?.domain) === site ? logos.data : null
  const logo = (url: string | null | undefined) =>
    url && importable(url) ? url : undefined
  return {
    brand: brandFromKit({
      name: profile.data?.brand_name ?? '',
      site: site ? `https://${site}` : '',
      colors: kit.data?.colors ?? [],
      fonts: kit.data?.fonts ?? [],
      logo: logo(own?.on_light),
      logoOnDark: logo(own?.on_dark),
      own: ownLook
    }),
    style,
    socials: socials.map(({ platform, url }) => ({ platform, url }))
  }
}
