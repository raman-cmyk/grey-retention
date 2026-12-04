'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { FormResult } from '@/components/ui/action-form'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { inboxConfig } from '../config'
import {
  pollWhileMore,
  runInboxStep,
  syncNowPollMs,
  syncNowStepMs
} from '../step'
import { syncWords } from './sync-words'

const domain = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/)
  .max(253)

const schema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('resolve_task'),
    task: z.uuid(),
    outcome: z.enum(['resolved', 'dismissed']),
    note: z.string().trim().max(500).optional()
  }),
  z.object({
    kind: z.literal('assign_sender'),
    sender: domain,
    brand: z.uuid()
  }),
  z.object({
    kind: z.literal('assign_message'),
    message: z.uuid(),
    brand: z.uuid()
  }),
  z.object({
    kind: z.literal('save_brand'),
    domain,
    alias: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9-]{1,39}$/),
    name: z.string().trim().min(1).max(120),
    niche: z.string().trim().min(1).max(60),
    senders: z.string().trim().max(2000).optional()
  }),
  // GROS-INS-003: the collector inbox and the competitor emails.
  z.object({ kind: z.literal('sync_now') }),
  z.object({
    kind: z.literal('email_format'),
    email: z.uuid(),
    format: z.enum(['design', 'text', 'rule'])
  }),
  z.object({
    kind: z.literal('best_pick'),
    email: z.uuid(),
    note: z.string().trim().min(1).max(200)
  }),
  z.object({ kind: z.literal('unpick'), email: z.uuid() }),
  z.object({
    kind: z.literal('email_removed'),
    email: z.uuid(),
    removed: z.enum(['1', '0'])
  })
])

/** Plain words for what the database refused. */
function refusal(error: { code?: string; message?: string }) {
  if (error.code === '42501') return 'Only platform admins can do this.'
  if ((error.code === 'PT409' || error.code === '23514') && error.message)
    return error.message.endsWith('.') ? error.message : `${error.message}.`
  return 'That did not work. Reload the page and try again.'
}

/**
 * The admin inbox page's actions (INB-004): resolve or dismiss a task,
 * assign an email or a whole sender to a brand, add or edit a brand; and
 * (GROS-INS-003) read the inbox now, correct an email's Design or Text,
 * pick or unpick a best email, remove one or put it back. A platform admin
 * session is checked here, and every command checks again in the
 * database (Sync now runs with the server's client after that check).
 */
export async function inboxAdminAction(
  _: FormResult,
  form: FormData
): Promise<FormResult> {
  await requireRequestContext('admin')
  const parsed = schema.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: 'Check the fields and try again.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Supabase authentication required.' }
  const x = parsed.data
  if (x.kind === 'sync_now') {
    // The scheduled sweep's own inbox step, now: the same lease keeps two
    // reads from overlapping. It reads again while more emails are waiting
    // (up to 30 seconds), so a backlog of approved emails comes in with a
    // few presses instead of one email a press.
    const service = createServiceClient()
    if (!service) return { error: 'Server configuration unavailable.' }
    const result = syncWords(
      await runInboxStep(service, inboxConfig(), {
        timeoutMs: syncNowStepMs,
        poll: (d, t) => pollWhileMore(d, t, Date.now() + syncNowPollMs)
      })
    )
    revalidatePath('/admin/inbox')
    return result
  }
  let message = ''
  let error: { code?: string; message?: string } | null = null
  if (x.kind === 'resolve_task') {
    const r = await db.rpc('resolve_ops_task', {
      task: x.task,
      outcome: x.outcome,
      note: x.note || undefined
    })
    error = r.error
    message = x.outcome === 'resolved' ? 'Marked as done.' : 'Dismissed.'
  } else if (x.kind === 'assign_sender') {
    const r = await db.rpc('admin_assign_sender', {
      sender: x.sender,
      brand: x.brand
    })
    error = r.error
    message = `Assigned ${r.data ?? 0} ${r.data === 1 ? 'email' : 'emails'}. New emails from ${x.sender} go to this brand from now on.`
  } else if (x.kind === 'assign_message') {
    const r = await db.rpc('admin_assign_inbox_message', {
      message: x.message,
      brand: x.brand
    })
    error = r.error
    message = 'Assigned.'
  } else if (x.kind === 'email_format') {
    const r = await db.rpc('admin_set_email_format', {
      email: x.email,
      // Null puts the rule back (the generated type cannot say null).
      format: (x.format === 'rule' ? null : x.format) as string
    })
    error = r.error
    message =
      x.format === 'rule'
        ? 'Back to the rule.'
        : `Saved: stores see it as ${x.format === 'design' ? 'Design' : 'Text'}.`
  } else if (x.kind === 'best_pick') {
    const r = await db.rpc('admin_set_best_pick', {
      email: x.email,
      note: x.note
    })
    error = r.error
    message = 'Saved as a best pick. Every store sees it with your reason.'
  } else if (x.kind === 'unpick') {
    const r = await db.rpc('admin_unset_best_pick', { email: x.email })
    error = r.error
    message = 'No longer a best pick.'
  } else if (x.kind === 'email_removed') {
    const r = await db.rpc('admin_set_email_removed', {
      email: x.email,
      removed: x.removed === '1'
    })
    error = r.error
    message =
      x.removed === '1'
        ? 'Removed. No store sees it and no email is built from it.'
        : 'Restored. Stores see it again.'
  } else {
    const senders = (x.senders ?? '')
      .split(/[\s,]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
    if (senders.length > 10) return { error: 'At most 10 sender domains.' }
    const r = await db.rpc('admin_save_inbox_brand', {
      brand_domain: x.domain,
      alias: x.alias,
      name: x.name,
      brand_niche: x.niche,
      senders
    })
    error = r.error
    message = `Saved ${x.name}.`
  }
  if (error) return { error: refusal(error) }
  revalidatePath('/admin/inbox')
  return { message }
}
