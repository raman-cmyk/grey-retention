import 'server-only'
import { createHash } from 'node:crypto'
import { after } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { inviteLink } from '@/features/team/invite-link'
import { clientEnvironment } from '@/lib/env/client'
import { logger } from '@/lib/logger'
import { emailSender, type EmailSender } from '@/lib/providers/email'
import { createServiceClient } from '@/lib/supabase/service'
import {
  adminInvite,
  newMessage,
  supportAnswer,
  teamInvite,
  welcome
} from './emails'
import type { BuiltEmail } from './layout'

/**
 * EMAIL-SET-001: sends GROS's own emails. Every one is an extra: what it
 * tells about is already saved, so nothing here throws, and a caller that
 * does not need the answer runs it after its own (`after()`).
 */
type Db = NonNullable<ReturnType<typeof createServiceClient>>
export type Sent = 'off' | 'sent' | 'failed'

/**
 * The live app's address, for links and pictures; null when it is not set
 * in production, where an email would point to localhost.
 */
export function emailOrigin(): string | null {
  const app = clientEnvironment.NEXT_PUBLIC_APP_URL
  return process.env.NODE_ENV === 'production' && !app.startsWith('https://')
    ? null
    : app
}

/** The address a person logs in with; only a confirmed one. */
export async function confirmedAddress(db: Db, person: string) {
  const { data, error } = await db.auth.admin.getUserById(person)
  return error || !data.user?.email || !data.user.email_confirmed_at
    ? null
    : data.user.email
}

/** Runs an email's work after the person got their answer; never throws. */
export function emailSoon(work: () => Promise<unknown>) {
  if (!emailSender()) return
  after(() =>
    work().catch(() =>
      logger.error('GROS email not sent', { code: 'after_answer' })
    )
  )
}

async function quietly(
  what: string,
  work: (sender: EmailSender, app: string) => Promise<boolean>
): Promise<Sent> {
  const sender = emailSender()
  if (!sender) return 'off'
  const app = emailOrigin()
  if (!app) return 'failed'
  try {
    return (await work(sender, app)) ? 'sent' : 'failed'
  } catch {
    logger.error('GROS email not sent', { code: what })
    return 'failed'
  }
}

/** To the person who made a store. `to`: their verified session's address. */
export const emailWelcome = (v: {
  to: string
  store: string
  storeId: string
}) =>
  quietly('welcome', (sender, app) =>
    sender.send({
      to: v.to,
      ...welcome(app, v),
      idempotencyKey: `welcome-${v.storeId}`
    })
  )

/** A store invite an admin saved or renewed, read back as it was saved. */
export const emailStoreInvite = (
  find: { store: string; email: string } | { invite: string; store: string },
  roleLabel: Record<string, string>
) =>
  quietly('store_invite', async (sender, app) => {
    const db = createServiceClient()
    if (!db) return false
    const open = db
      .from('tenant_invites')
      .select('id,email,role,expires_at,tenants(name)')
      .eq('tenant_id', find.store)
      .is('accepted_at', null)
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString())
    const { data } = await (
      'invite' in find
        ? open.eq('id', find.invite)
        : open.eq('email', find.email)
    )
      .limit(1)
      .maybeSingle()
    if (!data?.tenants) return false
    return sender.send({
      to: data.email,
      ...teamInvite(app, {
        to: data.email,
        store: data.tenants.name,
        role: roleLabel[data.role] ?? data.role,
        link: inviteLink(app, data.email)
      }),
      idempotencyKey: `invite-${data.id}-${Date.parse(data.expires_at)}`
    })
  })

export const emailAdminInvite = (v: {
  to: string
  role: string
  invite: string
}) =>
  quietly('admin_invite', (sender, app) =>
    sender.send({
      to: v.to,
      ...adminInvite(app, { ...v, link: inviteLink(app, v.to) }),
      idempotencyKey: `admin-invite-${v.invite}`
    })
  )

/** An admin's reply, to the person who asked. */
export const emailSupportAnswer = (v: { ticket: string; reply: string }) =>
  quietly('support_answer', async (sender, app) => {
    const db = createServiceClient()
    if (!db) return false
    const { data } = await db
      .from('support_tickets')
      .select('subject,creator_id,tenant_id,revision')
      .eq('id', v.ticket)
      .maybeSingle()
    if (!data) return false
    // Someone who left the store no longer reads its conversations.
    const { data: member } = await db
      .from('tenant_memberships')
      .select('id')
      .eq('tenant_id', data.tenant_id)
      .eq('profile_id', data.creator_id)
      .eq('status', 'active')
      .maybeSingle()
    if (!member) return false
    const to = await confirmedAddress(db, data.creator_id)
    if (!to) return false
    return sender.send({
      to,
      ...supportAnswer(app, { subject: data.subject, reply: v.reply }),
      idempotencyKey: `support-${v.ticket}-${data.revision}`
    })
  })

/** At most this many admins are told about one message... */
const adminLimit = 5
/** ...and about this many messages a day (from one store, or the website). */
const dailyMessages = 20

/** Tells the active admins about a question or a website message. */
export const emailAdmins = ({
  storeId,
  ...v
}: Parameters<typeof newMessage>[1] & { storeId?: string }) =>
  quietly('admins', async (sender, app) => {
    const db = createServiceClient()
    if (!db) return false
    const since = new Date(Date.now() - 86_400_000).toISOString()
    const day = storeId
      ? await db
          .from('support_messages')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', storeId)
          .gte('created_at', since)
      : await (db as SupabaseClient)
          .from('website_messages')
          .select('id', { count: 'exact', head: true })
          .gte('created_at', since)
    if (day.error || (day.count ?? 0) > dailyMessages) return false
    const { data } = await db
      .from('platform_admins')
      .select('profile_id')
      .eq('active', true)
      .order('created_at')
      .limit(adminLimit)
    const email: BuiltEmail = newMessage(app, v)
    // The same message sent twice in a day is one email.
    const key = createHash('sha256').update(JSON.stringify(v)).digest('hex')
    let all = (data ?? []).length > 0
    for (const admin of data ?? []) {
      const to = await confirmedAddress(db, admin.profile_id)
      if (!to) continue
      const sent = await sender.send({
        to,
        ...email,
        idempotencyKey: `admins-${key.slice(0, 32)}-${admin.profile_id}`
      })
      all = all && sent
    }
    return all
  })
