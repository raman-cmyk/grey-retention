import 'server-only'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { liveSiteFetcher } from '@/features/onboarding/site/fetch'
import { homeUrl } from '@/features/onboarding/site/fetch-hosts'
import { listBrandPopups } from '@/features/popups/data'
import { popupToolsIn } from '@/features/popups/store-check'
import { readStoreEmbed } from '@/features/popups/store-embed'
import { logger } from '@/lib/logger'
import { KlaviyoError } from '@/lib/providers/klaviyo/client'
import { createClient } from '@/lib/supabase/server'
import {
  holesMs,
  memoryMs,
  open,
  patient,
  recall,
  storeKey,
  type Opened,
  type Recalled
} from './read'
import {
  readKlaviyoPopups,
  type KlaviyoPopups,
  type SitePopup,
  type SitePopups
} from './site-popups'

/**
 * FLOW-110: is there a popup on the store's website now? Klaviyo's live
 * forms, the popup GROS shows, and popup apps the home page loads. Read
 * only; a part that fails is said, never taken for "no popup".
 */
const budgetMs = 10_000

type Db = NonNullable<Awaited<ReturnType<typeof createClient>>>
type Unread = NonNullable<SitePopups['unread']>

function unreadWords(error: unknown): Unread {
  const e = error instanceof KlaviyoError ? error : null
  logger.warn('journey.popups_unread', {
    kind: e?.kind ?? 'unknown',
    status: e?.details.status ?? 0
  })
  switch (e?.kind) {
    case 'missing_scope':
      return {
        reason:
          'Your Klaviyo key cannot read forms. Make a new key in Klaviyo with read access to Forms, then connect it here.',
        settings: true
      }
    case 'bad_key':
      return { reason: 'Your Klaviyo key no longer works.', settings: true }
    case 'rate_limited':
      return {
        reason: 'Klaviyo asked GROS to slow down. Try again in a minute.',
        settings: false
      }
    default:
      return {
        reason: 'Klaviyo did not answer just now. Try again in a minute.',
        settings: false
      }
  }
}

async function fromKlaviyo(
  context: ClientRequestContext,
  opened: Opened
): Promise<Recalled<KlaviyoPopups> | Unread> {
  try {
    return await recall(
      context.tenantId,
      storeKey(context, opened),
      'site-popups',
      () => {
        const until = Date.now() + budgetMs
        return patient(
          () => readKlaviyoPopups(opened.client, () => Date.now() < until),
          until
        )
      },
      {
        keepMs: (popups) => (popups.complete ? memoryMs : holesMs),
        whole: (popups) => popups.complete,
        keep: !opened.sample
      }
    )
  } catch (error) {
    return unreadWords(error)
  }
}

/** The popup GROS shows: the newest one that is on (one per store). */
async function fromGros(db: Db, tenantId: string) {
  const [popups, embed] = await Promise.all([
    listBrandPopups(db, tenantId),
    readStoreEmbed(db, tenantId)
  ])
  const on = popups
    .filter(({ popup }) => popup.status === 'published')
    .sort((a, b) =>
      (b.popup.publishedAt ?? '').localeCompare(a.popup.publishedAt ?? '')
    )
  return on.map(({ popup, stats }, i) => ({
    formId: popup.klaviyo.formId,
    shown: i === 0,
    seen: !!(embed?.installedSeenAt ?? popup.installedSeenAt),
    popup: {
      id: popup.id,
      from: 'gros',
      name: popup.name,
      says: null,
      stats: stats
        ? { views: stats.views, submissions: stats.submissions }
        : null
    } satisfies SitePopup
  }))
}

/** Popup apps on the store's home page; null when it could not be opened. */
async function fromSite(
  db: Db,
  tenantId: string
): Promise<Recalled<string[] | null> | null> {
  const { data } = await db
    .from('brand_profiles')
    .select('domain')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  const domain = data?.domain
  const home = domain ? homeUrl(domain) : null
  if (!domain || !home) return null
  return recall(
    tenantId,
    `${tenantId}:site:${domain}`,
    'site-tools',
    async () => {
      const page = await liveSiteFetcher(domain).fetch(home)
      return page.ok ? popupToolsIn(page.html) : null
    },
    {
      keepMs: (tools) => (tools ? memoryMs : holesMs),
      whole: (tools) => tools !== null,
      keep: true
    }
  )
}

/** A part that fails is null, and logged. */
const softly = <T>(part: string, read: Promise<T>) =>
  read.catch((error: unknown) => {
    logger.warn('journey.popups_part_failed', {
      part,
      error: error instanceof Error ? error.name : 'unknown'
    })
    return null
  })

/** Null when Klaviyo is not open: the page says that itself. */
export async function sitePopups(
  context: ClientRequestContext
): Promise<(SitePopups & Pick<Recalled<unknown>, 'updating' | 'at'>) | null> {
  const opened = await open(context)
  if (opened.state !== 'open') return null
  const db = await createClient()
  const [klaviyo, gros, tools] = await Promise.all([
    fromKlaviyo(context, opened),
    db ? softly('gros', fromGros(db, context.tenantId)) : [],
    // The sample store has no website to open.
    db && !opened.sample ? softly('site', fromSite(db, context.tenantId)) : null
  ])
  const popups = 'value' in klaviyo ? klaviyo : null
  const old = [popups, tools].filter((read) => read?.updating)
  return {
    ...combine(
      'value' in klaviyo ? klaviyo.value : klaviyo,
      gros,
      tools?.value ?? null
    ),
    updating: old.length > 0,
    at: old.length ? Math.min(...old.map((read) => read!.at!)) : null
  }
}

export function combine(
  klaviyo: KlaviyoPopups | Unread,
  gros: Awaited<ReturnType<typeof fromGros>> | null,
  tools: string[] | null
): SitePopups {
  const read = 'popups' in klaviyo ? klaviyo : null
  const forms = read?.popups ?? []
  // A GROS popup kept as a Klaviyo form is one popup, not two.
  const asForm = (id: string | null) => forms.find((f) => f.id === id)
  const mine = (gros ?? []).map((g) => ({ ...g, form: asForm(g.formId) }))
  const own = new Set(mine.map((g) => g.form?.id))
  return {
    live: [
      ...mine
        .filter((g) => g.form || (g.shown && g.seen))
        .map((g) => ({ ...g.popup, stats: g.form?.stats ?? g.popup.stats })),
      ...forms
        .filter((f) => !f.backInStock && !own.has(f.id))
        .map(({ id, name, says, stats }) => ({
          id,
          from: 'klaviyo' as const,
          name,
          says,
          stats
        }))
    ],
    waiting: mine
      .filter((g) => !g.form && g.shown && !g.seen)
      .map((g) => g.popup),
    backInStock: forms.filter((f) => f.backInStock).map((f) => f.name),
    off: read?.off ?? 0,
    tools: tools ?? [],
    site: tools !== null,
    unread:
      'reason' in klaviyo
        ? klaviyo
        : !klaviyo.complete
          ? {
              reason: 'Klaviyo did not give all of your forms.',
              settings: false
            }
          : !gros
            ? {
                reason: 'Your GROS popups could not be read.',
                settings: false
              }
            : null
  }
}
