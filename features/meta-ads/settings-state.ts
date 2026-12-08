import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { createServiceClient } from '@/lib/supabase/service'
import {
  metaClient,
  metaConfig,
  type MetaAdAccount
} from '@/lib/providers/meta-ads'
import {
  metaAdsStatus,
  readMetaConnection,
  type MetaAdsStatus
} from './connection'

/** META-ADS-001: the Meta card in Settings (never the token). */
export type MetaSettings = {
  /** The platform has a Meta app set up (META_APP_ID, META_APP_SECRET). */
  ready: boolean
  status: MetaAdsStatus | null
  /**
   * For the owner, signed in but with no ad account chosen yet: the
   * accounts Meta lists for the login (null when they could not be read).
   */
  accounts: MetaAdAccount[] | null
}

export async function metaSettings(
  db: SupabaseClient<Database>,
  tenantId: string,
  owner: boolean
): Promise<MetaSettings> {
  const config = metaConfig()
  const status = await metaAdsStatus(db, tenantId)
  let accounts: MetaAdAccount[] | null = null
  if (
    config &&
    owner &&
    status?.connected &&
    status.status === 'connected' &&
    !status.accountId
  ) {
    const service = createServiceClient()
    const connection = service
      ? await readMetaConnection(service, tenantId).catch(() => null)
      : null
    if (connection)
      accounts = await metaClient(config)
        .adAccounts(connection.token)
        .then((list) => list.filter((a) => a.active))
        .catch(() => null)
  }
  return { ready: !!config, status, accounts }
}
