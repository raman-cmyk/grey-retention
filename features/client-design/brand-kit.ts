import 'server-only'
import { untyped } from '@/features/popups/data'
import { socialProfileUrl, type SocialPlatform } from './social-platforms'
import type { ClientDesignDb } from './store'

export type DesignFact = {
  id: string
  fact: string
  source_url: string
  approved_by: string
  approved_at: string
}

export async function readDesignFacts(db: ClientDesignDb, tenantId: string) {
  const result = await untyped(db)
    .from('brand_design_facts')
    .select('id,fact,source_url,approved_by,approved_at')
    .eq('tenant_id', tenantId)
    .order('approved_at', { ascending: false })
    .limit(250)
  if (result.error)
    throw new Error('The approved brand facts could not be read.')
  return (result.data ?? []) as DesignFact[]
}

export function designClaimEvidence(
  approved: readonly string[],
  facts: readonly Pick<DesignFact, 'fact'>[],
  products: readonly { title: string }[],
  inventories: readonly { variants: { title: string }[] }[]
) {
  return [
    ...new Set(
      [
        ...approved,
        ...facts.map(({ fact }) => fact),
        ...products.map(({ title }) => title),
        ...inventories.flatMap(({ variants }) =>
          variants.map(({ title }) => title)
        )
      ]
        .map((value) => value.trim())
        .filter((value) => value.length > 1 && value !== 'Default Title')
    )
  ]
}

export type BrandDesignSocial = {
  id: string
  platform: SocialPlatform
  url: string
  icon_light_path: string | null
  icon_dark_path: string | null
}

export const brandDesignIcons = 'brand-design-icons'

export async function readBrandSocials(db: ClientDesignDb, tenantId: string) {
  const result = await untyped(db)
    .from('brand_design_socials')
    .select('id,platform,url,icon_light_path,icon_dark_path')
    .eq('tenant_id', tenantId)
    .order('platform')
  if (result.error) throw new Error('The brand social links could not be read.')
  return ((result.data ?? []) as BrandDesignSocial[]).filter((row) =>
    socialProfileUrl(row.platform, row.url)
  )
}
