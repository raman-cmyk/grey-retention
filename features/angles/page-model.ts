import 'server-only'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { configuredPrompt } from '@/features/prompts/configured'
import { klaviyoMode } from '@/features/connections/live-klaviyo'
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
import { readAngles } from './read'
import { readUndoable } from '@/features/brand-undo/read'
import type { Undoable } from '@/features/brand-undo/undoable'
import { angleDb } from './store'
import { hasApprovedAngle } from './use'
import { maxAngles, type Angle } from './view'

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
      /** UI-BRAND-12: his latest decision, while it can be undone. */
      undo?: Undoable | null
    }

/** Shows the owner "Approve your angles": only when he approved none yet. */
export async function needsAngles(context: {
  tenantId: string
  tenantRole: string | null
}): Promise<boolean> {
  if (context.tenantRole !== 'owner' || process.env.AUTH_MODE === 'demo')
    return false
  try {
    const db = await createClient()
    return !!db && (await hasApprovedAngle(db, context.tenantId)) === false
  } catch {
    return false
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
    const [{ angles, refused, connection }, brand, waiting, sync, changes] =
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
          .maybeSingle(),
        owner ? readUndoable(db, t) : []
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
      undo: changes.find((c) => c.part === 'angle') ?? null,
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
