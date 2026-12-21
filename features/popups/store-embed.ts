import 'server-only'
import { untyped } from './data'
import type { Db } from './lists'

/**
 * POP-AUTO-102: the store's one embed line ("gs_…"). Members read it with
 * their own client (the row rules decide); an owner or admin makes it the
 * first time it is needed (`popup_store_embed`).
 */

export type StoreEmbed = {
  publicId: string
  /** When an allowed website of the store first asked for its popup. */
  installedSeenAt: string | null
  installedOrigin: string | null
  /** The latest time it asked (recorded at most every 10 minutes). */
  lastSeenAt: string | null
}

const toEmbed = (r: Record<string, unknown>): StoreEmbed => ({
  publicId: String(r.public_id ?? r.publicId),
  installedSeenAt:
    ((r.installed_seen_at ?? r.installedSeenAt) as string | null) ?? null,
  installedOrigin:
    ((r.installed_origin ?? r.installedOrigin) as string | null) ?? null,
  lastSeenAt: ((r.last_seen_at ?? r.lastSeenAt) as string | null) ?? null
})

export async function readStoreEmbed(
  db: Db,
  tenantId: string
): Promise<StoreEmbed | null> {
  const { data, error } = await untyped(db)
    .from('popup_store_embeds')
    .select('public_id,installed_seen_at,installed_origin,last_seen_at')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw new Error(error.message ?? 'store embed')
  return data ? toEmbed(data) : null
}

/** Makes the store's embed id if it has none (owner or admin). */
export async function ensureStoreEmbed(
  db: Db,
  tenantId: string
): Promise<StoreEmbed | null> {
  const { data, error } = await untyped(db).rpc('popup_store_embed', {
    t: tenantId
  })
  if (error || !data || typeof data !== 'object') return null
  return toEmbed(data as Record<string, unknown>)
}

/** The one line to add to the store's website. */
export function embedSnippet(appOrigin: string, storeId: string) {
  return `<script async src="${appOrigin}/api/popups/v1/embed" data-gros-store="${storeId}"></script>`
}

/** Plain steps for a Shopify store, and the text to send to whoever runs it. */
export function installSteps(snippet: string, storeHost: string | null) {
  const steps = [
    'In Shopify, open Online Store → Themes.',
    'On your current theme, click … → Edit code.',
    'Open layout/theme.liquid.',
    'Paste the line just above </head>.',
    'Click Save.'
  ]
  const message = [
    `Hi, please add this one line to ${storeHost ?? 'our store'} so our sign-up popup can show. It loads a small script from GROS and does nothing else to the site.`,
    '',
    snippet,
    '',
    'On Shopify:',
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    'Other platforms: paste it into the site-wide header (just above </head>) on every page.',
    'Thank you!'
  ].join('\n')
  return { steps, message }
}
