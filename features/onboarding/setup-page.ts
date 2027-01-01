import 'server-only'
import { unstable_rethrow } from 'next/navigation'
import { anglesPage, type AnglesView } from '@/features/angles/page-model'
import { insightsDb } from '@/features/audiences/insights-db'
import { storedInsights } from '@/features/audiences/stored'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import {
  readFooterBrand,
  type FooterBrandView
} from '@/features/brand-footer/data'
import type { Known } from '@/features/brand-profile/known'
import { readKnown } from '@/features/brand-profile/known-read'
import { connectorOrigin } from '@/features/client-design/config'
import { mcpPath } from '@/features/client-design/oauth'
import { designDb } from '@/features/client-design/store'
import { needsPage } from '@/features/needs/page-read'
import type { Need } from '@/features/needs/registry'
import {
  shopifySettings,
  type ShopifySettings
} from '@/features/shopify/connection'
import { logger } from '@/lib/logger'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { applyCorrections, listCorrections } from './brand-book-corrections'
import { brandTokens } from './brand-tokens'
import { readSoldOutPromotions } from './choices'
import type { SetupPlace } from './flow-model'
import { skillUploadedAt } from '@/features/new-clients/store'
import { setupRivals, type SetupRivals } from './rivals'

/** The owner's own Claude: the address to add, and whether it came by. */
export type ClaudeLink = {
  /** What he adds in Claude; null until GROS has its public address. */
  url: string | null
  connected: boolean
  /** When his Claude last asked GROS for work. */
  lastSeen: string | null
  /** The design skill can be downloaded from GROS. */
  skill?: boolean
}

export type CustomerLines = { who: string[]; love: string[]; worries: string[] }

/** What the open page shows besides the steps; each null when unreadable. */
export type SetupExtras = {
  shopify?: ShopifySettings | null
  claude?: ClaudeLink | null
  known?: Known | null
  /** The corner radius of the website's own buttons, in px. */
  buttonRadius?: number | null
  footer?: FooterBrandView | null
  /** Sold out products he still promotes, by id. */
  products?: Set<string> | null
  customers?: CustomerLines | null
  /** What the store's own orders say about its customers. */
  orders?: { label: string; value: string }[]
  angles?: AnglesView | null
  rivals?: SetupRivals | null
  needs?: Need[] | null
}

type Db = NonNullable<Awaited<ReturnType<typeof createClient>>>

const settle = <T>(part: string, work: Promise<T>) =>
  work.catch((error: unknown) => {
    unstable_rethrow(error)
    logger.warn('Setup page part unreadable', {
      part,
      code: String((error as { code?: unknown })?.code ?? 'unknown')
    })
    return null
  })

/** The owner's Claude connection (only his own: other people's is theirs). */
async function claudeLink(
  context: ClientRequestContext
): Promise<ClaudeLink | null> {
  const origin = connectorOrigin()
  const url = origin ? origin + mcpPath : null
  const service =
    context.tenantRole === 'owner' && process.env.AUTH_MODE !== 'demo'
      ? createServiceClient()
      : null
  if (!service) return { url, connected: false, lastSeen: null }
  const [{ data, error }, skill] = await Promise.all([
    designDb(service)
      .from('client_design_credentials')
      .select('last_seen_at,refresh_expires')
      .eq('tenant_id', context.tenantId)
      .eq('actor_id', context.userId)
      .is('revoked_at', null)
      .gt('refresh_expires', new Date().toISOString())
      .order('last_seen_at', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle(),
    skillUploadedAt()
  ])
  if (error) throw error
  return {
    url,
    connected: !!data,
    lastSeen: data?.last_seen_at ?? null,
    skill: !!skill
  }
}

/** Who buys, what they want and what stops them, his corrections applied. */
async function customerLines(
  db: Db,
  tenantId: string,
  known: Promise<Known | null>
): Promise<CustomerLines> {
  const [facts, corrections] = await Promise.all([
    known.then((k) => k?.facts ?? []),
    listCorrections(db, tenantId)
  ])
  const of = (topic: string) =>
    facts.filter((f) => f.topic === topic).map((f) => f.statement)
  const { observed } = applyCorrections(
    {
      observed: {
        customers: {
          who: of('audience'),
          love: of('review_theme'),
          worries: of('objection')
        }
      }
    },
    corrections
  )
  return observed.customers
}

/** The numbers worth a glance, only those the orders really gave. */
async function orderFacts(db: Db, tenantId: string) {
  const { data, error } = await insightsDb(db)
    .from('customer_insights')
    .select('insights')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw error
  const read = storedInsights(data?.insights)
  if (!read || 'empty' in read) return []
  const { aov, daysToSecond, repeatRate } = read.headline
  const usual =
    Number.isFinite(aov) && aov > 0 ? orderMoney(aov, read.currency) : null
  return [
    ...(usual ? [{ label: 'Usual order', value: usual }] : []),
    ...(daysToSecond !== null
      ? [
          {
            label: 'Until they buy again',
            value: `${Math.round(daysToSecond)} days`
          }
        ]
      : []),
    { label: 'Buy more than once', value: `${Math.round(repeatRate * 100)}%` }
  ]
}

function orderMoney(amount: number, currency: string | null) {
  if (currency)
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency,
        maximumFractionDigits: 0
      }).format(amount)
    } catch {
      /* An unknown currency code: the number alone. */
    }
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(
    amount
  )
}

const unreadFacts = (known: Known) =>
  known.unread.some((part) => part === 'brand' || part === 'findings')

/** Reads only what the open page shows. */
export async function setupExtras(
  context: ClientRequestContext,
  place: SetupPlace
): Promise<SetupExtras> {
  const db = await createClient()
  if (!db) return {}
  const t = context.tenantId
  const known = () => settle('known', readKnown(db, t))
  switch (place) {
    case 'connect':
    case 'learn':
    case 'ready': {
      const [shopify, claude, needs] = await Promise.all([
        place === 'ready' ? null : settle('shopify', shopifySettings(db, t)),
        settle('claude', claudeLink(context)),
        place === 'ready' ? needsPage(t) : null
      ])
      return { shopify, claude, needs }
    }
    case 'claude':
      return { claude: await settle('claude', claudeLink(context)) }
    case 'look': {
      const [look, tokens, footer] = await Promise.all([
        known(),
        settle('tokens', brandTokens(db, t)),
        settle('footer', readFooterBrand(db, t))
      ])
      return {
        known: look,
        buttonRadius: tokens?.['radius.button'] ?? null,
        footer
      }
    }
    case 'products': {
      const [catalog, products] = await Promise.all([
        known(),
        settle('product choices', readSoldOutPromotions(db, t))
      ])
      return { known: catalog, products }
    }
    case 'customers': {
      const facts = known()
      const [read, customers, orders] = await Promise.all([
        facts,
        settle('customers', customerLines(db, t, facts)),
        settle('orders', orderFacts(db, t))
      ])
      return {
        // Lines from facts that could not be read are not "none found".
        customers: read && !unreadFacts(read) ? customers : null,
        orders: orders ?? []
      }
    }
    case 'angles':
      return { angles: await settle('angles', anglesPage()) }
    case 'words':
      return { known: await known() }
    case 'rivals':
      return { rivals: await setupRivals(context) }
    case 'check':
      return { needs: await needsPage(t) }
    default:
      return {}
  }
}
