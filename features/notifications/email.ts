import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { logger } from '@/lib/logger'
import { untyped } from '@/features/popups/data'
import type { NotificationMailer } from '@/lib/providers/notification-email'
import type { Database } from '@/lib/supabase/database.types'

type Db = SupabaseClient<Database>

/** Notices emailed per sweep at most (the rest wait for the next one). */
export const noticeEmailLimit = 100

/**
 * PICK-107: the scheduled sweep's email step. The database hands out each
 * notice once (`claim_notification_emails`: only where the owner turned
 * email on, only notices made since, a drafts notice once it is quiet for
 * an hour) and records it; each is then given to the mailer. A claim already
 * recorded is never claimed again, so a retried or doubled sweep emails
 * nothing twice. EMAIL-SET-001: an email that went out is recorded as sent;
 * one that did not, or found no time before `deadline`, is given back and
 * goes at the next sweep.
 */
export async function sendNoticeEmails(
  db: Db,
  mailer: NotificationMailer,
  limit = noticeEmailLimit,
  deadline = Infinity
) {
  const { data, error } = await db.rpc('claim_notification_emails', {
    lim: limit
  })
  if (error) throw error
  let sent = 0
  const settle = async (notice: string, went: boolean) => {
    const settled = await untyped(db).rpc('settle_notification_email', {
      notice,
      sent: went
    })
    if (settled.error)
      logger.error('Notice email not settled', { code: settled.error.code })
  }
  for (const notice of data ?? []) {
    if (Date.now() >= deadline) {
      await settle(notice.notification_id, false)
      continue
    }
    try {
      const { simulated } = await mailer.deliver({
        tenantId: notice.tenant_id,
        recipientId: notice.recipient_id,
        template: notice.kind,
        idempotencyKey: notice.notification_id,
        message: notice.message,
        href: notice.href
      })
      sent++
      if (!simulated) await settle(notice.notification_id, true)
    } catch {
      await settle(notice.notification_id, false)
    }
  }
  return { sent }
}
