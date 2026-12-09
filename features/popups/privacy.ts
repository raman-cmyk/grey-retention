import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { capturedPrivacyUrl } from '@/features/brand/onboarding/site/privacy-data'
import { discoverPrivacyUrl } from './privacy-discovery'
import {
  isPrivacyPolicyUrl,
  storePolicyUrl
} from '@/features/brand/onboarding/site/privacy'

type Db = SupabaseClient<Database>

const field = (value: unknown, key: string): unknown =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)[key]
    : undefined

/**
 * Reuse the store's approved footer link, onboarding's captured policy,
 * or an existing site finding that cites the policy itself. No guessed
 * route or AI call. Older stores without a saved source use one bounded,
 * cached homepage lookup.
 * Each query remains scoped to this workspace and every URL is rechecked
 * against its current website. A failed optional source leaves the other
 * sources available.
 */
export async function brandPrivacyUrl(
  db: Db,
  tenantId: string,
  domain: string
): Promise<string | null> {
  if (!domain) return null
  const [approved, captured, findings] = await Promise.allSettled([
    db
      .from('delivery_policies')
      .select('defaults')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
    capturedPrivacyUrl(db, tenantId, domain),
    db
      .from('brand_findings')
      .select('evidence')
      .eq('tenant_id', tenantId)
      .eq('source', 'site')
      .is('superseded_at', null)
      .order('created_at', { ascending: false })
      .limit(500)
  ])
  const approvedUrl =
    approved.status === 'fulfilled' && !approved.value.error
      ? storePolicyUrl(
          field(approved.value.data?.defaults, 'privacyUrl'),
          domain
        )
      : null
  if (approvedUrl) return approvedUrl
  if (captured.status === 'fulfilled' && captured.value) return captured.value
  if (findings.status === 'fulfilled' && !findings.value.error) {
    for (const finding of findings.value.data ?? []) {
      const url = storePolicyUrl(field(finding.evidence, 'url'), domain)
      if (url && isPrivacyPolicyUrl(url)) return url
    }
  }
  return storePolicyUrl(await discoverPrivacyUrl(domain), domain)
}
