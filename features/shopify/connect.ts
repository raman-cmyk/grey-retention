import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { siteName } from '@/features/brand-profile/mismatch'
import { ShopifyError } from '@/lib/providers/shopify/errors'
import {
  ShopifyKeyStore,
  type StoreKey
} from '@/lib/providers/shopify/key-store'
import { readShop, type Shop } from '@/lib/providers/shopify/reads'
import {
  SampleShopifyStore,
  sampleShop
} from '@/lib/providers/shopify/sample-store'
import { shopifyRpc } from './rpc'

type Db = SupabaseClient<Database>
export type Answer = { error?: string; message?: string }
/** `other`: its website is not this brand's, so it may be a wrong store. */
export type Connected = Answer & { other?: boolean }

/** The app's Client ID, as Shopify's Dev Dashboard shows it. */
export function checkClientId(input: unknown): Answer {
  const id = typeof input === 'string' ? input.trim() : ''
  if (!id) return { error: 'Paste the app’s Client ID.' }
  if (/^[a-f0-9]{32}$/i.test(id)) return {}
  if (/^\d+$/.test(id))
    return {
      error:
        'That is the app’s number from the address bar, not its Client ID. Open the app’s Settings page in Shopify and copy the Client ID there.'
    }
  if (/^shp[a-z]+_/.test(id))
    return {
      error:
        'That is a secret, not the Client ID. The Client ID is 32 letters and numbers. Put the secret in the other field.'
    }
  return {
    error: 'That is not a Client ID. It is 32 letters and numbers, no spaces.'
  }
}
export function checkClientSecret(input: unknown): Answer {
  const secret = typeof input === 'string' ? input.trim() : ''
  if (!secret) return { error: 'Paste the app’s Client secret.' }
  if (/^shp(at|ca|ua)_/.test(secret))
    return {
      error:
        'That is an access token, not the Client secret. Open the app’s Settings page in Shopify and copy the Client secret there.'
    }
  return /^[\x21-\x7e]{16,200}$/.test(secret)
    ? {}
    : { error: 'That is not a Client secret. Copy it whole, with no spaces.' }
}

/** What GROS must be allowed to read. Changing a thing includes reading it. */
const needed = [
  ['read_products', 'write_products'],
  ['read_discounts', 'write_discounts']
] as const
export const missingReads = (scopes: string[]) =>
  needed.flatMap(([read, write]) =>
    scopes.includes(read) || scopes.includes(write) ? [] : [read]
  )

/** What the owner reads when Shopify refuses, in plain words. */
export function refusalWords(error: unknown): string {
  const kind = error instanceof ShopifyError ? error.kind : 'unavailable'
  return `${
    {
      rejected:
        'Shopify did not accept this Client ID and secret. Copy both again from the app’s Settings page in Shopify.',
      not_installed:
        'The app is not installed on this store yet. In Shopify’s Dev Dashboard, open the app and choose Install app, then pick this store. Also check the store address.',
      other_organization:
        'This app and this store belong to different Shopify accounts. Make the app in the account that owns the store.',
      unknown_store:
        'Shopify knows no store at this address. Check it in Shopify under Settings, then Domains: it ends in .myshopify.com.',
      missing_access: accessWords,
      rate_limited:
        'Shopify asked us to slow down. Wait a minute, then try again.',
      unavailable:
        'We could not reach Shopify just now. Try again in a few minutes.',
      invalid_response:
        'Shopify answered in a way we do not understand yet. Try again later.'
    }[kind]
  } Nothing was saved.`
}
const accessWords =
  'The app may not read everything GROS needs. In Shopify’s Dev Dashboard, make a new version of the app with read_products and read_discounts, release it, and approve it on your store.'

/** The store as it was just read, ready to be saved. */
export type ReadStore = {
  kind: 'key' | 'sign_in'
  live: boolean
  shop: Shop
  keyHint: string | null
  canWrite: boolean
  expiresAt: string | null
  payload: unknown
}

export async function saveStore(
  db: Db,
  input: { tenantId: string; userId: string; read: ReadStore }
): Promise<boolean> {
  const { read } = input
  const saved = await shopifyRpc(db)('save_shopify_connection', {
    t: input.tenantId,
    actor: input.userId,
    connection: {
      kind: read.kind,
      live: read.live,
      shopDomain: read.shop.domain,
      shopName: read.shop.name,
      currency: read.shop.currency,
      ...(read.keyHint ? { keyHint: read.keyHint } : {}),
      canWrite: read.canWrite,
      ...(read.expiresAt ? { expiresAt: read.expiresAt } : {})
    },
    payload: read.payload
  })
  return !saved.error
}

/**
 * Checks the store's key with Shopify and saves it when it can read what
 * GROS needs. The key goes only to that store's own address and to the
 * database command; it is never logged or shown again.
 */
export async function connectStoreKey(
  db: Db,
  input: {
    tenantId: string
    userId: string
    key: StoreKey
    mode: 'live' | 'sample'
    /** The brand's website, to notice another brand's store. */
    website: string
  },
  open: (key: StoreKey) => Pick<ShopifyKeyStore, 'ask' | 'scopes'> = keyOf(
    input.mode,
    input.website
  )
): Promise<Connected> {
  const begun = await shopifyRpc(db)('begin_shopify_check', {
    t: input.tenantId,
    actor: input.userId
  })
  if (begun.error)
    return {
      error:
        begun.error.code === 'PT409'
          ? 'You tried several times in a short time. Wait 15 minutes, then try again. Nothing was saved.'
          : begun.error.code === '42501'
            ? 'Only the workspace owner can connect Shopify.'
            : 'We could not check this just now. Try again. Nothing was saved.'
    }
  let shop: Shop
  let scopes: string[]
  try {
    const store = open(input.key)
    scopes = await store.scopes()
    if (missingReads(scopes).length)
      return { error: `${accessWords} Nothing was saved.` }
    shop = await readShop(store)
  } catch (error) {
    return { error: refusalWords(error) }
  }
  const saved = await saveStore(db, {
    ...input,
    read: {
      kind: 'key',
      live: input.mode === 'live',
      // A renamed store answers at its old address too: the one it says.
      shop,
      keyHint: input.key.clientId.slice(-4),
      canWrite: scopes.some((s) => s.startsWith('write_')),
      expiresAt: null,
      payload: {
        clientId: input.key.clientId,
        clientSecret: input.key.clientSecret
      }
    }
  })
  if (!saved)
    return {
      error:
        'We could not save this connection. Nothing was changed. Try again.'
    }
  // The products are read by the same job as Klaviyo's sales.
  const klaviyo = await db
    .from('workspace_connections')
    .select('mode,status')
    .eq('tenant_id', input.tenantId)
    .eq('provider', 'klaviyo')
    .maybeSingle()
  const ready =
    klaviyo.data?.status === 'connected' &&
    (klaviyo.data.mode === 'live') === (input.mode === 'live')
  const other = otherBrand(shop, input.website)
  return {
    message: [
      `Shopify connected: ${shop.name}.`,
      ready
        ? 'GROS reads its products in about 15 minutes.'
        : 'Connect Klaviyo too, so GROS can read its products.',
      scopes.includes('write_discounts')
        ? 'It makes a discount code there only when you press the button, and changes nothing else.'
        : 'It only reads your store. To let it make discount codes, add write_discounts to the app in Shopify.',
      other
        ? `Its website is ${shop.website}, but this brand’s is ${input.website}. If this is the wrong store, disconnect it now: within the hour GROS checks your discount codes there.`
        : ''
    ]
      .filter(Boolean)
      .join(' '),
    ...(other ? { other } : {})
  }
}

/** Whether the store's website is not the brand's. */
export function otherBrand(shop: Shop, website: string) {
  const [theirs, ours] = [siteName(shop.website), siteName(website)]
  const own = shop.domain.replace('.myshopify.com', '')
  return !!ours && !!theirs && ours !== theirs && ours !== own
}

function keyOf(mode: 'live' | 'sample', website: string) {
  return (key: StoreKey): Pick<ShopifyKeyStore, 'ask' | 'scopes'> => {
    if (mode === 'live') return new ShopifyKeyStore(key, { timeoutMs: 8_000 })
    const store = new SampleShopifyStore(website || undefined)
    return {
      ask: (document, variables) => store.ask(document, variables),
      scopes: async () => {
        if (
          key.domain !== sampleShop.domain ||
          key.clientId !== sampleShop.clientId ||
          key.clientSecret !== sampleShop.clientSecret
        )
          throw new ShopifyError('rejected')
        return ['read_products', 'read_discounts', 'write_discounts']
      }
    }
  }
}
