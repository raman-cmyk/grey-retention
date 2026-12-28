import 'server-only'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { configuredPrompt } from '@/features/prompts/configured'
import { klaviyoMode } from '@/features/connections/live-klaviyo'
import { readPages } from '@/lib/db/read-pages'
import { logger } from '@/lib/logger'
import { createClient } from '@/lib/supabase/server'
import {
  learnFromAdsContext,
  learnFromAdsInstructions,
  learnFromAdsKey,
  learnFromAdsVersion
} from './ads-prompt'
import { angleCode } from './ads-paste'
import { angleReaderReady } from './live'
import { angleColumns, angleDb } from './store'
import {
  maxAngles,
  rankedAngles,
  type Angle,
  type AngleRow,
  type EmailTag
} from './view'

export type AnglesView =
  | { state: 'error'; owner: boolean; reason: string }
  | {
      state: 'ready'
      owner: boolean
      tenantId: string
      /** At most six: the approved ones, then the best proven suggestions. */
      angles: Angle[]
      approved: number
      /** Suggestions that do not fit in the six. */
      more: number
      /** Past emails: being read now, waiting to try again, or neither. */
      emails: 'reading' | 'waiting' | null
      /** The prompt for the owner's Claude; null until a website is saved. */
      adsPrompt: string | null
    }

type Db = NonNullable<Awaited<ReturnType<typeof createClient>>>

/** Every stored angle, the best first, with its proof from stored numbers. */
export async function readAngles(db: Db, tenantId: string) {
  const m = angleDb(db)
  const [rows, tags, connection] = await Promise.all([
    m
      .from('brand_angles')
      .select(angleColumns)
      .eq('tenant_id', tenantId)
      .order('created_at')
      .limit(200),
    readPages((from, to) =>
      m
        .from('klaviyo_campaigns')
        .select('angle_id,angle_offer,results')
        .eq('tenant_id', tenantId)
        .eq('status', 'sent')
        .not('angle_id', 'is', null)
        // ANGLE-005: an email that is to be read again proves nothing yet.
        .not('angle_read_at', 'is', null)
        .order('message_id')
        .range(from, to)
    ),
    db
      .from('workspace_connections')
      .select('mode,status,account_currency')
      .eq('tenant_id', tenantId)
      .eq('provider', 'klaviyo')
      .maybeSingle()
  ])
  const error = rows.error ?? tags.error ?? connection.error
  if (error) throw error
  return {
    connection: connection.data,
    refused: (rows.data ?? [])
      .filter((a) => a.state === 'rejected')
      .map((a) => a.words),
    angles: rankedAngles(
      rows.data as AngleRow[],
      (tags.data ?? []) as EmailTag[],
      connection.data?.account_currency ?? null
    )
  }
}

/** `/brand/angles`: what the owner approves, and the prompt for his ads. */
export async function anglesPage(): Promise<AnglesView> {
  const context = await requireRequestContext('client')
  const owner = context.tenantRole === 'owner'
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return {
      state: 'error',
      owner,
      reason: 'Sign in through Supabase to see your angles.'
    }
  const t = context.tenantId
  try {
    const m = angleDb(db)
    const [{ angles, refused, connection }, brand, waiting, sync] =
      await Promise.all([
        readAngles(db, t),
        db
          .from('brand_profiles')
          .select('brand_name,domain')
          .eq('tenant_id', t)
          .maybeSingle(),
        m
          .from('klaviyo_campaigns')
          .select('message_id')
          .eq('tenant_id', t)
          .eq('status', 'sent')
          .is('angle_read_at', null)
          .or('channel.is.null,channel.eq.email')
          .limit(1),
        m
          .from('klaviyo_campaign_syncs')
          .select('angles_reason')
          .eq('tenant_id', t)
          .maybeSingle()
      ])
    const error = brand.error ?? waiting.error ?? sync.error
    if (error) throw error
    const live =
      connection?.status === 'connected' &&
      connection.mode === 'live' &&
      klaviyoMode() === 'live' &&
      angleReaderReady()
    const shown = angles.slice(0, maxAngles)
    const domain = brand.data?.domain?.trim() ?? ''
    return {
      state: 'ready',
      owner,
      tenantId: t,
      angles: shown,
      approved: angles.filter((a) => a.state === 'approved').length,
      more: angles.length - shown.length,
      emails:
        !live || !waiting.data?.length
          ? null
          : sync.data?.angles_reason
            ? 'waiting'
            : 'reading',
      adsPrompt:
        owner && domain
          ? (
              await configuredPrompt(
                {
                  key: learnFromAdsKey,
                  version: learnFromAdsVersion,
                  context: learnFromAdsContext({
                    name: brand.data?.brand_name ?? '',
                    domain,
                    code: angleCode(t),
                    known: shown.map((a) => a.words),
                    // The latest: the prompt has to fit in a link.
                    refused: refused.slice(-6).reverse()
                  })
                },
                learnFromAdsInstructions
              )
            ).instructions
          : null
    }
  } catch (error) {
    logger.warn('Angles page not read', {
      code: String((error as { code?: unknown })?.code ?? 'angles_read_error')
    })
    return {
      state: 'error',
      owner,
      reason: 'Your angles could not be read just now. Try again in a minute.'
    }
  }
}

export type AnglesSummary = { approved: number; waiting: number }

/** How many are approved and wait, for the Brand page's link; null when unknown. */
export async function anglesSummary(): Promise<AnglesSummary | null> {
  const context = await requireRequestContext('client')
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo') return null
  try {
    const { angles } = await readAngles(db, context.tenantId)
    return {
      approved: angles.filter((a) => a.state === 'approved').length,
      waiting: angles.filter((a) => a.state === 'suggested').length
    }
  } catch (error) {
    logger.warn('Angles summary not read', {
      code: String((error as { code?: unknown })?.code ?? 'angles_read_error')
    })
    return null
  }
}
