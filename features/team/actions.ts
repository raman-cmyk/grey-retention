'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import type { FormResult } from '@/components/ui/action-form'
import { clientEnvironment } from '@/lib/env/client'
import { getServerEnvironment } from '@/lib/env/server'
import { inviteMailer } from '@/lib/providers/invite-email'
import { createClient } from '@/lib/supabase/server'
import { inviteLink } from './invite-link'
import {
  canManageTeam,
  inviteSchema,
  memberChangeSchema,
  roleLabel
} from './rules'

const notAllowed = 'Only the owner or a manager can change the team.'

/** The signed-in owner or manager, before any input is read. */
async function managerSession() {
  const context = await requireRequestContext('client')
  if (!canManageTeam(context.tenantRole)) return { error: notAllowed } as const
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' } as const
  return { context, db } as const
}

type DbError = { code?: string; message?: string }
const says = (error: DbError, text: string) =>
  (error.message ?? '').startsWith(text)

function failed(error: DbError): FormResult {
  if (error.code === 'PT409') {
    if (says(error, 'Already a member'))
      return { error: 'This person is already on the team.' }
    if (says(error, 'Deactivated member'))
      return {
        error:
          'This person is deactivated. Use Reactivate in the members list instead.'
      }
    if (says(error, 'Already invited'))
      return {
        error:
          'This person already has an invite. Use Resend on their invite instead.'
      }
    if (says(error, 'This invite was cancelled or accepted'))
      return {
        error: 'This invite was already cancelled or accepted. Reload the page.'
      }
    return {
      error:
        'Someone changed this in another window. Reload the page and try again.'
    }
  }
  if (error.code === '42501') {
    if (says(error, 'The owner'))
      return { error: 'The owner’s access cannot be changed here.' }
    if (says(error, 'You cannot change your own access'))
      return {
        error: 'You cannot change your own access. Ask the owner.'
      }
    if (says(error, 'Member unavailable') || says(error, 'Invite unavailable'))
      return { error: 'This is no longer on your team. Reload the page.' }
    return { error: notAllowed }
  }
  if (error.code === '23514')
    return { error: 'Check the details and try again.' }
  return { error: 'We could not save this. Nothing was changed. Try again.' }
}

const refresh = () => revalidatePath('/settings')
const text = (form: FormData, key: string) => {
  const value = form.get(key)
  return typeof value === 'string' ? value : ''
}

/**
 * An invite's answer. `field: 'email'` marks a refusal about the address
 * (not an address, already on the team or invited), which a form shows
 * under its Email field; the others (no right, signed out, a failed save)
 * are about the session, not what was typed.
 */
export type InviteResult = FormResult & { field?: 'email' }
const aboutTheAddress = [
  'Already a member',
  'Deactivated member',
  'Already invited'
]

/** Invites and resends one workspace, or one person, may email in 24 hours. */
const dailyInviteEmails = 20

type Session = Exclude<
  Awaited<ReturnType<typeof managerSession>>,
  { error: string }
>

/**
 * Emails a saved invite (TEAM-INVITE-001). The address, role and expiry come
 * from the saved row, and the workspace log (which already holds this
 * invite) counts the day's emails. Never throws: the invite stays saved.
 */
async function emailInvite(
  { context, db }: Session,
  invite: string
): Promise<'off' | 'sent' | 'limit' | 'failed'> {
  const mailer = inviteMailer()
  if (!mailer) return 'off'
  const app = clientEnvironment.NEXT_PUBLIC_APP_URL
  // An app address left unset would email people a link to localhost.
  if (process.env.NODE_ENV === 'production' && !app.startsWith('https://'))
    return 'failed'
  try {
    const [row, day] = await Promise.all([
      db
        .from('tenant_invites')
        .select('email,role,expires_at')
        .eq('tenant_id', context.tenantId)
        .eq('id', invite)
        .maybeSingle(),
      db
        .from('workspace_events')
        .select('id', { count: 'exact', head: true })
        // Also this person's in their other workspaces: a new workspace
        // does not start a new allowance.
        .or(`tenant_id.eq.${context.tenantId},actor_id.eq.${context.userId}`)
        .in('kind', ['invitation_simulated', 'invitation_resent'])
        .gte('created_at', new Date(Date.now() - 86_400_000).toISOString())
    ])
    if (row.error || !row.data || day.error || day.count === null)
      return 'failed'
    if (day.count > dailyInviteEmails) return 'limit'
    const sent = await mailer.send({
      to: row.data.email,
      workspace: context.tenantName,
      role: roleLabel[row.data.role],
      link: inviteLink(app, row.data.email),
      // A resend moves the expiry, so it is a new email; a retry is not.
      idempotencyKey: `invite-${invite}-${Date.parse(row.data.expires_at)}`
    })
    return sent ? 'sent' : 'failed'
  } catch {
    return 'failed'
  }
}

const notEmailed = {
  off: 'No email was sent: email sending is not switched on yet. Press Copy link and send it to them.',
  limit:
    'No email was sent: today’s limit is reached. Press Copy link and send it to them.',
  failed: 'The email did not go out. Press Copy link and send it to them.'
}

/** "Invite as Staff / Manager": saves the invite, then emails it. */
export async function inviteTeammate(
  _state: FormResult,
  form: FormData
): Promise<InviteResult> {
  const session = await managerSession()
  if ('error' in session) return { error: session.error }
  const parsed = inviteSchema.safeParse({
    email: text(form, 'email'),
    role: text(form, 'role')
  })
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return {
      error: issue?.message ?? 'Check the invite.',
      ...(issue?.path[0] === 'email' ? { field: 'email' as const } : {})
    }
  }
  const { context, db } = session
  const saved = await db.rpc('invite_team', {
    t: context.tenantId,
    email: parsed.data.email,
    role: parsed.data.role
  })
  if (saved.error) {
    const answer = failed(saved.error)
    return saved.error.code === 'PT409' &&
      aboutTheAddress.some((t) => says(saved.error, t))
      ? { ...answer, field: 'email' }
      : answer
  }
  const emailed = saved.data ? await emailInvite(session, saved.data) : 'failed'
  refresh()
  const as = `${parsed.data.email} as ${roleLabel[parsed.data.role]}.`
  return {
    message:
      emailed === 'sent'
        ? `Invite emailed to ${as}`
        : `Invite saved for ${as} ${notEmailed[emailed]}`
  }
}

const inviteTarget = z.object({ id: z.uuid() })

/** "Resend": 7 more days, and the email again. */
export async function resendInvite(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await managerSession()
  if ('error' in session) return { error: session.error }
  const picked = inviteTarget.safeParse({ id: form.get('id') })
  if (!picked.success) return { error: 'Reload the page and try again.' }
  const { context, db } = session
  const saved = await db.rpc('resend_team_invite', {
    t: context.tenantId,
    invite: picked.data.id
  })
  if (saved.error) return failed(saved.error)
  const emailed = await emailInvite(session, picked.data.id)
  refresh()
  return {
    message:
      emailed === 'sent'
        ? 'Invite emailed again. It is open for 7 more days.'
        : `Invite renewed for 7 more days. ${notEmailed[emailed]}`
  }
}

/** "Cancel" on a pending invite. */
export async function cancelInvite(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await managerSession()
  if ('error' in session) return { error: session.error }
  const picked = inviteTarget.safeParse({ id: form.get('id') })
  if (!picked.success) return { error: 'Reload the page and try again.' }
  const { context, db } = session
  const saved = await db.rpc('revoke_team_invite', {
    t: context.tenantId,
    invite: picked.data.id
  })
  if (saved.error) return failed(saved.error)
  refresh()
  return { message: 'Invite cancelled.' }
}

/**
 * Change a teammate's role, or deactivate / reactivate them, after the
 * person confirmed. `name` is only used for the message.
 */
export async function changeMember(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await managerSession()
  if ('error' in session) return { error: session.error }
  const parsed = memberChangeSchema.safeParse({
    id: form.get('id'),
    updatedAt: form.get('updatedAt'),
    role: form.get('role'),
    status: form.get('status')
  })
  if (!parsed.success) return { error: 'Reload the page and try again.' }
  const v = parsed.data
  const { context, db } = session
  const saved = await db.rpc('change_team_member', {
    t: context.tenantId,
    membership: v.id,
    expected_at: v.updatedAt,
    role: v.role,
    status: v.status
  })
  if (saved.error) return failed(saved.error)
  refresh()
  const who = text(form, 'name').trim().slice(0, 200) || 'Your teammate'
  const change = text(form, 'change')
  return {
    message:
      change === 'deactivate'
        ? `${who} was deactivated.`
        : change === 'reactivate'
          ? `${who} was reactivated.`
          : `${who} is now ${v.role === 'admin' ? 'a Manager' : 'Staff'}.`
  }
}
