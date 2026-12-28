'use server'

import { requireRequestContext } from '@/features/auth/application/request-context'
import { klaviyoMode } from '@/features/connections/live-klaviyo'
import { liveSiteFetcher } from '@/features/onboarding/site/fetch'
import { homeUrl } from '@/features/onboarding/site/fetch-hosts'
import { getServerEnvironment } from '@/lib/env/server'
import { logger } from '@/lib/logger'
import { createClient } from '@/lib/supabase/server'
import { readBrandInputs } from './data'
import { liveKlaviyoClient } from './lists'
import { appOrigin } from './page-model'
import {
  hasGrosLine,
  livePopupForms,
  pagesToOpen,
  popupToolsIn,
  type LivePopupForm
} from './store-check'
import { embedSnippet, ensureStoreEmbed, installSteps } from './store-embed'

/**
 * POP-UX-201: the checks before a popup goes live, each one a real look:
 * the store's own public pages (read only, the brand's own host) and the
 * live popups in its Klaviyo (read only). The owner or an admin asks.
 */

async function session() {
  const context = await requireRequestContext('client')
  if (!['owner', 'admin'].includes(context.tenantRole)) return null
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo') return null
  return { context, db }
}

export type StorePagesAnswer = {
  /** `unknown`: the store could not be opened. */
  line: 'found' | 'missing' | 'unknown'
  /** How many pages were read. */
  pages: number
  /** Popup tools the pages load, by name. */
  tools: string[]
}

export async function checkStorePages(): Promise<StorePagesAnswer> {
  const unknown: StorePagesAnswer = { line: 'unknown', pages: 0, tools: [] }
  const s = await session()
  if (!s || klaviyoMode() !== 'live') return unknown
  try {
    const [brand, embed] = await Promise.all([
      readBrandInputs(s.db, s.context.tenantId, s.context, {
        lists: false,
        privacy: false
      }),
      ensureStoreEmbed(s.db, s.context.tenantId)
    ])
    const home = brand.domain ? homeUrl(brand.domain) : null
    if (!home || !embed) return unknown
    const site = liveSiteFetcher(brand.domain!)
    const first = await site.fetch(home)
    if (!first.ok) return unknown
    const rest = await Promise.all(
      pagesToOpen(first.html, first.url).map((url) => site.fetch(url))
    )
    const pages = [first, ...rest].flatMap((p) => (p.ok ? [p.html] : []))
    return {
      line: pages.some((html) => hasGrosLine(html, embed.publicId))
        ? 'found'
        : 'missing',
      pages: pages.length,
      tools: [...new Set(pages.flatMap(popupToolsIn))]
    }
  } catch (error) {
    logger.warn('popups.store_check_failed', {
      error: error instanceof Error ? error.message : 'unknown'
    })
    return unknown
  }
}

export type KlaviyoPopupsAnswer = {
  read: boolean
  forms: LivePopupForm[]
}

/** The popups live in the store's own Klaviyo now. */
export async function checkKlaviyoPopups(): Promise<KlaviyoPopupsAnswer> {
  const s = await session()
  if (!s) return { read: false, forms: [] }
  try {
    const live = await liveKlaviyoClient(s.db, s.context.tenantId)
    if ('error' in live) return { read: false, forms: [] }
    return { read: true, forms: await livePopupForms(live.client) }
  } catch {
    return { read: false, forms: [] }
  }
}

export type LineAnswer = {
  error?: string
  snippet?: string
  steps?: string[]
  /** What the owner pastes into his own Claude to have it done. */
  forClaude?: string
}

/** The store's one line (made the first time) and how to add it. */
export async function readyLine(): Promise<LineAnswer> {
  const s = await session()
  if (!s) return { error: 'Only the owner or an admin can add the line.' }
  const [embed, origin, brand] = await Promise.all([
    ensureStoreEmbed(s.db, s.context.tenantId),
    appOrigin(),
    readBrandInputs(s.db, s.context.tenantId, s.context, {
      lists: false,
      privacy: false
    }).catch(() => null)
  ])
  if (!embed) return { error: 'The line could not be made. Try again.' }
  const snippet = embedSnippet(origin, embed.publicId)
  const host = brand?.domain ?? null
  return {
    snippet,
    steps: installSteps(snippet, host).steps,
    forClaude: claudeWords(snippet, host)
  }
}

function claudeWords(snippet: string, host: string | null) {
  return [
    `Please add one line to my Shopify store${host ? ` (${host})` : ''} so my GROS popup can show. Use my Shopify connector.`,
    '',
    'The line:',
    snippet,
    '',
    'What to do:',
    '1. Open my published theme and find layout/theme.liquid.',
    '2. If the line is already there, stop and tell me.',
    '3. Paste it just above </head>. Change nothing else.',
    '4. Show me the change and ask me before you publish it.'
  ].join('\n')
}
