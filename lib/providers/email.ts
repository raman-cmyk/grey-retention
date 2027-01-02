/**
 * EMAIL-SET-001: sends the emails GROS itself writes (team invites, welcome,
 * notices, support), through Resend's HTTPS API. It was the team invite's
 * own adapter (TEAM-INVITE-001).
 *
 * On only when the platform owner set both `EMAIL_PROVIDER_API_KEY` (a
 * Resend key, `re_…`) and `EMAIL_FROM` (an address on a domain verified in
 * Resend); otherwise `emailSender` is null and nothing is sent. Read at each
 * request. The key, the addresses and the words are never logged.
 */
import 'server-only'

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

export type OutgoingEmail = {
  to: string
  subject: string
  html: string
  text: string
  /** The same key sends one email, however often it is asked in a day. */
  idempotencyKey: string
}
export interface EmailSender {
  /** True when the provider took the email. Never throws. */
  send(email: OutgoingEmail): Promise<boolean>
}

export function emailSender(
  env: Record<string, string | undefined> = process.env,
  request: Fetch = fetch
): EmailSender | null {
  const key = env.EMAIL_PROVIDER_API_KEY?.trim()
  const from = env.EMAIL_FROM?.trim()
  if (!key?.startsWith('re_') || !from?.includes('@')) return null
  return {
    async send({ to, subject, html, text, idempotencyKey }) {
      try {
        const answer = await request('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey
          },
          body: JSON.stringify({ from, to: [to], subject, html, text }),
          signal: AbortSignal.timeout(10_000)
        })
        if (!answer.ok)
          console.error('GROS email refused', { status: answer.status })
        return answer.ok
      } catch {
        console.error('GROS email: provider not reached')
        return false
      }
    }
  }
}
