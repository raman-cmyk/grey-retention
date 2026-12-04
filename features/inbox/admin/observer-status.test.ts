// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import type { ObserverEmail } from '../observer-sheet'
import { observerStatus, scannerTaskKinds } from './observer-status'

const email = (id: string, domain: string): ObserverEmail => ({
  id,
  domain,
  alias: 'capture+greyobserver-abc@gmail.com',
  sender: 'hello@' + domain,
  gmailId: '',
  messageId: `<${id}@mail.${domain}>`
})

/** The admin's session: the inbox tables, read-only. */
function database(
  tables: {
    messages?: { id: string; transport_id: string | null }[]
    mailbox?: { last_polled_at: string | null; last_error_code: string | null }
    job?: {
      status: string
      last_error_code: string | null
      result: unknown
    } | null
  },
  error?: { message: string }
) {
  const from = vi.fn((table: string) => {
    const chain = {
      select: () => chain,
      like: () => chain,
      eq: () => chain,
      order: () => chain,
      limit: () => chain,
      range: async () => ({
        data: error ? null : (tables.messages ?? []),
        error: error ?? null
      }),
      maybeSingle: async () => ({
        data:
          table === 'inbox_mailboxes'
            ? (tables.mailbox ?? null)
            : (tables.job ?? null),
        error: null
      })
    }
    return chain
  })
  return { from } as never
}

describe('observerStatus (GROS-OBS-002)', () => {
  it('counts approved and imported emails per Sheet brand, by exact Sheet row', async () => {
    const status = await observerStatus(
      database({
        messages: [
          { id: 'm1', transport_id: 'observer:t1' },
          { id: 'm2', transport_id: 'observer:t3' },
          // An email the Sheet no longer approves counts nowhere.
          { id: 'm3', transport_id: 'observer:gone' }
        ],
        mailbox: {
          last_polled_at: '2026-12-04T09:52:25Z',
          last_error_code: null
        },
        job: {
          status: 'succeeded',
          last_error_code: null,
          result: { recorded: 0, more: true, notFound: 4 }
        }
      }),
      {
        read: async () => [
          email('t1', 'taylorstitch.com'),
          email('t2', 'taylorstitch.com'),
          email('t3', 'taylorstitch.com'),
          email('p1', 'puravidabracelets.com')
        ]
      }
    )
    expect(status).toEqual({
      sheet: {
        state: 'read',
        brands: [
          { domain: 'taylorstitch.com', approved: 3, imported: 2 },
          { domain: 'puravidabracelets.com', approved: 1, imported: 0 }
        ]
      },
      check: {
        at: '2026-12-04T09:52:25Z',
        error: null,
        notFound: 4,
        more: true
      }
    })
  })

  it('reports a failed Sheet read and a failed check without throwing', async () => {
    const status = await observerStatus(
      database({
        mailbox: {
          last_polled_at: null,
          last_error_code: 'observer_all_mail_hidden'
        },
        job: { status: 'failed', last_error_code: 'x', result: null }
      }),
      {
        read: async () => {
          throw new Error('sheet down')
        }
      }
    )
    expect(status.sheet).toEqual({ state: 'failed' })
    expect(status.check).toEqual({
      at: null,
      error: 'observer_all_mail_hidden',
      notFound: null,
      more: false
    })
    // A failed job is reported even when the mailbox has no code yet.
    const pending = await observerStatus(
      database({
        mailbox: { last_polled_at: null, last_error_code: null },
        job: {
          status: 'retry_wait',
          last_error_code: 'imap_timeout',
          result: null
        }
      }),
      { read: async () => [] }
    )
    expect(pending.check.error).toBe('imap_timeout')
  })

  it('throws when the database cannot be read', async () => {
    await expect(
      observerStatus(database({}, { message: 'down' }), {
        read: async () => []
      })
    ).rejects.toMatchObject({ message: 'down' })
  })

  it('names only the old scanner’s tasks as hidden in Sheet mode', () => {
    expect(scannerTaskKinds).toEqual([
      'inbox_unknown_sender',
      'inbox_opt_in',
      'inbox_unsubscribed',
      'inbox_pending_subscription'
    ])
    expect(scannerTaskKinds).not.toContain('inbox_auth_failed')
  })
})
