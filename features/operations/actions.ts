'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { z } from 'zod'
import type { FormResult } from '@/components/ui/action-form'
import {
  requireRequestContext,
  activeTenantCookieName
} from '@/features/auth/application/request-context'
import {
  emailAdmins,
  emailSoon,
  emailSupportAnswer
} from '@/features/gros-emails/send'
import { createClient } from '@/lib/supabase/server'
// Team changes live in features/team (UIR-019).
const schema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('open_ticket'),
    ticketKind: z.enum(['support', 'feedback']),
    subject: z.string().trim().min(2).max(200),
    body: z.string().trim().min(1).max(5000)
  }),
  z.object({
    kind: z.literal('reply_ticket'),
    id: z.uuid(),
    tenant: z.uuid(),
    revision: z.coerce.number().int().positive(),
    body: z.string().trim().min(1).max(5000),
    state: z.enum(['open', 'in_progress', 'closed'])
  })
])
/**
 * Plain words for a member's support question and reply on Settings
 * (UI-SETd), and for the admin's reply on Support (ADM-MENU-001).
 */
type Words = { invalid: string; done: string }
const memberWords = new Map<string, Words>([
  [
    'open_ticket',
    {
      invalid: 'Write a subject of at least 2 characters, and your question.',
      done: 'Sent to support. Their reply shows here.'
    }
  ],
  ['reply_ticket', { invalid: 'Write your reply first.', done: 'Reply sent.' }]
])
const adminWords: Words = {
  invalid: 'Write a reply of 1 to 5,000 characters.',
  done: 'Reply sent. The store reads it in Settings.'
}
export async function operationAction(
  _: FormResult,
  form: FormData
): Promise<FormResult> {
  const surface = form.get('surface') === 'admin' ? 'admin' : 'client',
    ctx = await requireRequestContext(surface),
    v = schema.safeParse(Object.fromEntries(form)),
    words =
      surface === 'client'
        ? memberWords.get(String(form.get('kind')))
        : adminWords
  if (!v.success)
    return { error: words?.invalid ?? 'Check the operation fields.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return {
      error: words
        ? 'Please sign in again. Nothing was sent.'
        : 'Supabase authentication required.'
    }
  const x = v.data
  const t = ctx.kind === 'client' ? ctx.tenantId : 'tenant' in x ? x.tenant : ''
  try {
    let r
    if (x.kind === 'open_ticket')
      r = await db.rpc('open_support_ticket', {
        t,
        kind: x.ticketKind,
        subject: x.subject,
        body: x.body
      })
    if (x.kind === 'reply_ticket')
      r = await db.rpc('reply_support', {
        t,
        ticket: x.id,
        expected_revision: x.revision,
        body: x.body,
        state: x.state
      })
    if (r?.error) throw r.error
    for (const path of ['/settings', '/admin/support']) revalidatePath(path)
    // EMAIL-SET-001: the person who asked is told of an admin's answer, and
    // the admins of what a store writes.
    if (ctx.kind === 'client')
      emailSoon(() =>
        emailAdmins({
          from: 'store',
          storeId: ctx.tenantId,
          who: ctx.tenantName,
          ...(x.kind === 'open_ticket' ? { about: x.subject } : {}),
          message: x.body
        })
      )
    else if (x.kind === 'reply_ticket')
      emailSoon(() => emailSupportAnswer({ ticket: x.id, reply: x.body }))
    return {
      message:
        words?.done ??
        'Authorized operation persisted. External delivery and billing remain simulated.'
    }
  } catch (e) {
    const v = e as { code?: string; message?: string }
    return {
      error:
        v.code === '42501'
          ? words
            ? 'This ticket is not open to you any more. Reload the page.'
            : 'Permission denied.'
          : v.code === 'PT409'
            ? 'This version changed. Refresh before retrying.'
            : v.code === '23514'
              ? v.message
              : v.code === '23505'
                ? 'An open invitation or definition already exists.'
                : words
                  ? 'We could not send this. Nothing was saved. Try again.'
                  : 'Operation could not be saved.'
    }
  }
}
export async function acceptInvite(
  _: FormResult,
  form: FormData
): Promise<FormResult> {
  const id = z.uuid().safeParse(form.get('id'))
  if (!id.success) return { error: 'Invalid invitation.' }
  const db = await createClient()
  if (!db) return { error: 'Sign in to accept your invitation.' }
  const r = await db.rpc('accept_team_invite', { invite: id.data })
  // BAS-005: an expired or cancelled invite (23514, raised only by its
  // expiry check), and someone the workspace removed (PT409), are told what
  // to do; anything else as before.
  if (r.error?.code === '23514')
    return {
      error:
        'This invitation has expired or was cancelled. Ask the workspace for a new one.'
    }
  if (r.error?.code === 'PT409')
    return { error: 'Ask the workspace to reactivate you.' }
  if (r.error || !r.data)
    return {
      error: 'Invitation is unavailable for your verified account email.'
    }
  // An invite accepted before answers again with its workspace, also for
  // someone removed since: only a workspace they can open is opened.
  const opened = await db.rpc('resolve_client_context', {
    requested_tenant_id: r.data
  })
  if (opened.error || !opened.data?.[0])
    return { error: 'Ask the workspace to reactivate you.' }
  ;(await cookies()).set(activeTenantCookieName, r.data, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/'
  })
  redirect('/home')
}
