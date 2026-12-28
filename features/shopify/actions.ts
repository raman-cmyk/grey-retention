'use server'

import { revalidatePath } from 'next/cache'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { checkShopDomain } from '@/features/connections/credentials'
import { getServerEnvironment } from '@/lib/env/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { checkStore } from './check'
import {
  checkClientId,
  checkClientSecret,
  connectStoreKey,
  type Answer
} from './connect'
import { shopifyMode } from './mode'
import { shopifyRpc } from './rpc'

/** The signed-in owner and the service client, or what to tell them. */
async function ownerSession() {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can manage Shopify.' } as const
  const mode = shopifyMode()
  const db = createServiceClient()
  if (!db || mode === 'off' || getServerEnvironment().AUTH_MODE === 'demo')
    return { error: 'Shopify is not set up for GROS yet.' } as const
  return { context, db, mode } as const
}

/** "Connect Shopify" in Settings: the store's own key (SHOPIFY-ACCESS). */
export async function connectShopifyKey(
  _: Answer,
  form: FormData
): Promise<Answer> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const { context, db, mode } = session
  const domain = checkShopDomain(form.get('shop'))
  if (!domain.ok) return { error: domain.error }
  const wrong = [
    checkClientId(form.get('clientId')),
    checkClientSecret(form.get('clientSecret'))
  ].find((a) => a.error)
  if (wrong) return wrong
  const brand = await db
    .from('brand_profiles')
    .select('domain')
    .eq('tenant_id', context.tenantId)
    .maybeSingle()
  const { other, ...answer } = await connectStoreKey(db, {
    tenantId: context.tenantId,
    userId: context.userId,
    key: {
      domain: domain.value,
      clientId: String(form.get('clientId')).trim(),
      clientSecret: String(form.get('clientSecret')).trim()
    },
    mode,
    website: brand.data?.domain ?? ''
  })
  if (answer.message) {
    // The codes are checked at once, so a wrong one shows straight away.
    // Not in what may be another brand's store: there every code would be
    // missing, and a live popup would stop, before the owner can disconnect.
    if (!other) await checkStore(db, context.tenantId, { ms: 12_000 })
    revalidatePath('/settings')
    revalidatePath('/setup')
  }
  return answer
}

/** "Check now": stock, prices and codes, without waiting for the hour. */
export async function checkShopifyNow(): Promise<Answer> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const { context, db } = session
  const begun = await shopifyRpc(db)('begin_shopify_check', {
    t: context.tenantId,
    actor: context.userId
  })
  if (begun.error)
    return {
      error:
        begun.error.code === 'PT409'
          ? 'You checked several times in a short time. Wait 15 minutes, then try again.'
          : 'We could not check Shopify just now. Try again.'
    }
  const check = await checkStore(db, context.tenantId)
  revalidatePath('/settings')
  revalidatePath('/setup')
  if (check.state === 'checked')
    return {
      message: check.whole
        ? 'Checked. Stock and codes are up to date.'
        : 'Checked in part: Shopify did not answer about everything in time. GROS checks the rest within the hour.'
    }
  return {
    error:
      check.state === 'expired'
        ? 'Shopify stopped accepting this connection. Connect your store again.'
        : check.state === 'none'
          ? 'Connect your store first.'
          : 'We could not reach Shopify just now. Try again in a few minutes.'
  }
}

/** The owner disconnects: the key is deleted here at once. */
export async function disconnectShopifyStore(): Promise<Answer> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can disconnect Shopify.' }
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  const gone = await shopifyRpc(db)('disconnect_shopify', {
    t: context.tenantId
  })
  if (gone.error)
    return { error: 'Shopify could not be disconnected. Try again.' }
  revalidatePath('/settings')
  revalidatePath('/setup')
  return {
    message:
      'Shopify disconnected. Its key is deleted here. Products GROS already knows stay.'
  }
}
