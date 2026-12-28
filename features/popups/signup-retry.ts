import 'server-only'
import { z } from 'zod'
import { klaviyoMode } from '@/features/connections/live-klaviyo'
import { klaviyoWritesUnlocked } from '@/lib/env/server'
import { logger } from '@/lib/logger'

import { untyped } from './data'
import type { Db } from './lists'
import { klaviyoSubscriber, type PopupSubscriber } from './subscribe'

/**
 * POP-UX-201: sign-ups that did not reach Klaviyo are sent again by the
 * scheduled popup run, and the store's team is told once while some wait.
 * Nothing runs in sample mode or while the Klaviyo write lock is on.
 */

const claimed = z.array(
  z.object({
    id: z.uuid(),
    tenantId: z.uuid(),
    popupId: z.uuid(),
    email: z.string(),
    phone: z.string().nullable(),
    smsConsent: z.boolean(),
    listId: z.string(),
    answers: z
      .array(z.object({ question: z.string(), answer: z.string() }))
      .catch([]),
    offer: z
      .object({ label: z.string().nullable(), code: z.string().nullable() })
      .nullish()
      .catch(null)
  })
)
const waitingRows = z.array(
  z.object({
    tenantId: z.uuid(),
    popupId: z.uuid(),
    waiting: z.number(),
    connected: z.boolean()
  })
)

export type RetryResult = { tried: number; sent: number; alerts: number }

/** What the owner is told while sign-ups wait. */
export function waitingWords(waiting: number, connected: boolean) {
  const one = waiting === 1
  const emails = `${waiting} new ${one ? 'email' : 'emails'}`
  return connected
    ? `${emails} did not reach Klaviyo yet. ${one ? 'It is' : 'They are'} safe in GROS, and GROS keeps trying. If this stays, connect Klaviyo again.`
    : `Klaviyo is not connected. ${emails} ${one ? 'is' : 'are'} safe in GROS and ${one ? 'goes there by itself' : 'go there by themselves'} when you connect it again.`
}

const retryOn = () => klaviyoMode() === 'live' && klaviyoWritesUnlocked()

export async function runSignupRetry(
  db: Db,
  options: {
    deadline: number
    subscriber?: PopupSubscriber
    /** For tests: whether this server may send. */
    on?: boolean
  }
): Promise<RetryResult> {
  const result: RetryResult = { tried: 0, sent: 0, alerts: 0 }
  if (!(options.on ?? retryOn())) return result
  const subscriber = options.subscriber ?? klaviyoSubscriber(db)
  try {
    // Small claims: what is claimed is also sent before the time is up.
    while (Date.now() < options.deadline) {
      const { data, error } = await untyped(db).rpc('claim_popup_signups', {
        max: 10
      })
      if (error) throw new Error(error.message ?? 'claim_popup_signups')
      const batch = claimed.parse(data ?? [])
      if (!batch.length) break
      await Promise.all(
        batch.map(async (s) => {
          result.tried++
          const outcome = await subscriber.subscribe(s).catch(() => ({
            state: 'failed' as const,
            detail: 'Not sent yet: Klaviyo did not answer.'
          }))
          if (outcome.state === 'requested') result.sent++
          const saved = await untyped(db).rpc('finish_popup_signup', {
            signup: s.id,
            state: outcome.state,
            detail: outcome.detail
          })
          if (saved.error)
            logger.warn('popups.signup_retry_not_recorded', {
              code: saved.error.code
            })
        })
      )
    }
    const { data, error } = await untyped(db).rpc('popup_signups_waiting', {})
    if (error) throw new Error(error.message ?? 'popup_signups_waiting')
    for (const row of waitingRows.parse(data ?? [])) {
      if (row.waiting === 0) {
        await untyped(db).rpc('resolve_popup_alerts', {
          popup: row.popupId,
          kinds: ['signups_waiting']
        })
        continue
      }
      const raised = await untyped(db).rpc('raise_popup_alert', {
        t: row.tenantId,
        popup: row.popupId,
        alert_kind: 'signups_waiting',
        alert_action: 'none',
        words: waitingWords(row.waiting, row.connected)
      })
      if (raised.data === true) result.alerts++
    }
  } catch (error) {
    logger.warn('popups.signup_retry_failed', {
      error: error instanceof Error ? error.message : 'unknown'
    })
  }
  return result
}
