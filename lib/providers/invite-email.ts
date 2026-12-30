/**
 * TEAM-INVITE-001: the team invite email, through Resend's HTTPS API.
 *
 * On only when the platform owner set both `EMAIL_PROVIDER_API_KEY` (a
 * Resend key, `re_…`) and `EMAIL_FROM` (an address on a domain verified in
 * Resend); otherwise `inviteMailer` is null and nothing is sent. Read at
 * each request. The key and the addresses are never logged.
 */
import 'server-only'

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

export type InviteEmail = {
  to: string
  workspace: string
  role: string
  link: string
  /** The same key sends one email, however often it is asked. */
  idempotencyKey: string
}
export interface InviteMailer {
  /** True when the provider took the email. Never throws. */
  send(email: InviteEmail): Promise<boolean>
}

const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!
  )

/**
 * The workspace's name as it may stand in an email from GROS: one short
 * line, and never a web address, which mail apps would make a link.
 */
export function mailName(name: string) {
  const line = name
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim()
    .slice(0, 60)
  return !line || /:\/\/|www\.|\S\.\p{L}{2,}/iu.test(line) ? 'a team' : line
}

/** What the invited person reads. */
export function inviteWords({ to, workspace, role, link }: InviteEmail) {
  const name = mailName(workspace)
  const subject = `You are invited to ${name} on GROS`
  const lines = [
    `You are invited to join ${name} on GROS as ${role}.`,
    `Create your account with this email address: ${to}. Already have an account? Open the same link and press Log in.`,
    'Then press Accept invite. The invite ends in 7 days.'
  ]
  const ignore = 'Did not expect this? You can ignore this email.'
  const p = (text: string) => `<p style="margin:0 0 16px">${escape(text)}</p>`
  return {
    subject,
    text: [lines[0], link, ...lines.slice(1), ignore].join('\n\n'),
    html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#111;max-width:520px">${p(lines[0]!)}<p style="margin:0 0 16px"><a href="${escape(link)}" style="color:#0a4023;font-weight:bold">Join the team</a></p>${lines.slice(1).map(p).join('')}${p(ignore)}</div>`
  }
}

export function inviteMailer(
  env: Record<string, string | undefined> = process.env,
  request: Fetch = fetch
): InviteMailer | null {
  const key = env.EMAIL_PROVIDER_API_KEY?.trim()
  const from = env.EMAIL_FROM?.trim()
  if (!key?.startsWith('re_') || !from?.includes('@')) return null
  return {
    async send(email) {
      try {
        const answer = await request('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': email.idempotencyKey
          },
          body: JSON.stringify({ from, to: [email.to], ...inviteWords(email) }),
          signal: AbortSignal.timeout(10_000)
        })
        if (!answer.ok)
          console.error('invite email refused', { status: answer.status })
        return answer.ok
      } catch {
        console.error('invite email: provider not reached')
        return false
      }
    }
  }
}
