import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { safeNoticeHref } from '@/features/notifications/view'
import { emailSender } from '@/lib/providers/email'
import {
  FakeNotificationMailer,
  type NotificationMailer
} from '@/lib/providers/notification-email'
import type { Database } from '@/lib/supabase/database.types'
import { isNoticeEmailKind, notice } from './emails'
import { confirmedAddress, emailOrigin } from './send'

/**
 * EMAIL-SET-001: the mailer the scheduled sweep uses for notices: the real
 * one once email sending is set up, else the fake (nothing is sent).
 */
export function noticeMailer(db: SupabaseClient<Database>): NotificationMailer {
  const sender = emailSender()
  const app = emailOrigin()
  if (!sender || !app) return new FakeNotificationMailer()
  return {
    async deliver({
      tenantId,
      recipientId,
      template,
      idempotencyKey,
      message,
      href
    }) {
      if (!isNoticeEmailKind(template)) throw new Error('No email for this')
      const [to, store] = await Promise.all([
        confirmedAddress(db, recipientId),
        db.from('tenants').select('name').eq('id', tenantId).maybeSingle()
      ])
      if (!to || !store.data) throw new Error('No one to email')
      const sent = await sender.send({
        to,
        ...notice(app, {
          kind: template,
          message,
          path: safeNoticeHref(href),
          store: store.data.name
        }),
        idempotencyKey: `notice-${idempotencyKey}`
      })
      if (!sent) throw new Error('Not sent')
      return { reference: idempotencyKey, simulated: false }
    }
  }
}
