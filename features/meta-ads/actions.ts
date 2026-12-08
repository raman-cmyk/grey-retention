'use server'

import { revalidatePath } from 'next/cache'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { MetaError, metaClient, metaConfig } from '@/lib/providers/meta-ads'
import { metaRpc, readMetaConnection } from './connection'

type Answer = { error?: string; message?: string }

/**
 * META-ADS-001: the owner picks the ad account GROS reads. The account
 * must be one Meta lists for the saved token (checked here, live); then an
 * ads read is queued at once.
 */
export async function chooseMetaAdAccountAction(
  _: Answer,
  form: FormData
): Promise<Answer> {
  const ctx = await requireRequestContext('client')
  if (ctx.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can choose the ad account.' }
  const account = String(form.get('account') ?? '')
  if (!/^[0-9]{1,30}$/.test(account)) return { error: 'Choose an ad account.' }
  const config = metaConfig()
  const db = createServiceClient()
  if (!config || !db || process.env.AUTH_MODE === 'demo')
    return { error: 'Meta is not set up for GROS yet.' }
  const connection = await readMetaConnection(db, ctx.tenantId).catch(
    () => null
  )
  if (!connection || connection.status !== 'connected')
    return { error: 'Connect Meta again, then choose the ad account.' }
  try {
    const found = (await metaClient(config).adAccounts(connection.token)).find(
      (a) => a.id === account && a.active
    )
    if (!found)
      return { error: 'Meta does not list that ad account for this login.' }
    const chosen = await metaRpc(db)('choose_meta_ad_account', {
      t: ctx.tenantId,
      actor: ctx.userId,
      account: found.id,
      account_name: found.name,
      account_currency: found.currency
    })
    if (chosen.error)
      return { error: 'The ad account could not be saved. Try again.' }
  } catch (error) {
    if (error instanceof MetaError && error.code === 'expired') {
      await metaRpc(db)('expire_meta_connection', {
        t: ctx.tenantId,
        expected: connection.revision
      })
      revalidatePath('/settings')
      return { error: 'Meta stopped accepting the login. Connect again.' }
    }
    return { error: 'Meta did not answer. Try again in a minute.' }
  }
  revalidatePath('/settings')
  revalidatePath('/brand')
  return {
    message:
      'Ad account chosen. GROS reads its ads in about 15 minutes, then every week.'
  }
}

/** The owner disconnects Meta: the token is deleted; findings stay. */
export async function disconnectMetaAdsAction(): Promise<Answer> {
  const ctx = await requireRequestContext('client')
  if (ctx.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can disconnect Meta.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Sign in to manage Meta.' }
  const r = await metaRpc(db)('disconnect_meta_ads', { t: ctx.tenantId })
  if (r.error) return { error: 'Meta could not disconnect. Try again.' }
  revalidatePath('/settings')
  revalidatePath('/brand')
  return {
    message:
      'Meta is disconnected and its access removed from GROS. What GROS already learned from the ads stays.'
  }
}
