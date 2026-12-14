import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { storePolicyUrl, type PrivacyPolicyLink } from './privacy'
import { bareDomain } from './fetch-hosts'

type Db = SupabaseClient<Database>
type PrivacyRow = {
  tenant_id: string
  run_id: string
  domain: string
  url: string
  source_page: string
  label: string
  read_at: string
}

/** Narrow overlay until the next generated database schema includes this table. */
type PrivacyDatabase = {
  public: {
    Tables: {
      brand_privacy_links: {
        Row: PrivacyRow
        Insert: never
        Update: never
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      record_site_privacy: {
        Args: {
          job: string
          lease: string
          policy_url: string
          source_page: string
          link_label: string
        }
        Returns: boolean
      }
    }
  }
}

const privacyDatabase = (db: Db) =>
  db as unknown as SupabaseClient<PrivacyDatabase>

/** The source reader writes only through its lease-checked server command. */
export function recordSitePrivacy(
  db: Db,
  job: string,
  lease: string,
  link: PrivacyPolicyLink
) {
  return privacyDatabase(db).rpc('record_site_privacy', {
    job,
    lease,
    policy_url: link.url,
    source_page: link.page,
    link_label: link.label
  })
}

/** A previously discovered policy from the workspace's current site only. */
export async function capturedPrivacyUrl(
  db: Db,
  tenantId: string,
  domain: string
): Promise<string | null> {
  const saved = await privacyDatabase(db)
    .from('brand_privacy_links')
    .select('domain,url,source_page')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (saved.error) throw saved.error
  if (
    saved.data?.domain !== bareDomain(domain) ||
    !storePolicyUrl(saved.data?.source_page, domain)
  )
    return null
  return storePolicyUrl(saved.data?.url, domain)
}
