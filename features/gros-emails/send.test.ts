import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const send = vi.hoisted(() => vi.fn())
const on = vi.hoisted(() => ({ value: true }))
vi.mock('@/lib/providers/email', () => ({
  emailSender: () => (on.value ? { send } : null)
}))
const soon = vi.hoisted(() => ({ work: [] as (() => Promise<unknown>)[] }))
vi.mock('next/server', () => ({
  after: (work: () => Promise<unknown>) => soon.work.push(work)
}))
const db = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => db.client
}))
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() }
}))
import { noticeMailer } from './notice-mailer'
import {
  emailAdmins,
  emailSoon,
  emailStoreInvite,
  emailSupportAnswer,
  emailWelcome
} from './send'

type Rows = Record<string, { data?: unknown; count?: number }>
/** Answers each table with one fixed result, whatever it is asked. */
function database(rows: Rows, confirmed = true) {
  return {
    from: (table: string) => {
      const answer = { data: null, count: 0, error: null, ...rows[table] }
      const chain: Record<string, unknown> = {
        maybeSingle: async () => answer,
        then: (done: (v: unknown) => void) => done(answer)
      }
      for (const m of ['select', 'eq', 'is', 'gt', 'gte', 'order', 'limit'])
        chain[m] = () => chain
      return chain
    },
    auth: {
      admin: {
        getUserById: async (id: string) => ({
          data: {
            user: {
              email: `${id}@example.com`,
              email_confirmed_at: confirmed ? '2027-01-01' : null
            }
          },
          error: null
        })
      }
    }
  }
}
beforeEach(() => {
  on.value = true
  soon.work = []
  send.mockReset().mockResolvedValue(true)
  db.client = null
})
const shop = { to: 'ana@example.com', store: 'Cedar Lane', storeId: 's1' }

describe('sending', () => {
  it('does nothing until email sending is set up', async () => {
    on.value = false
    expect(await emailWelcome(shop)).toBe('off')
    emailSoon(async () => undefined)
    expect(soon.work).toHaveLength(0)
    expect(noticeMailer({} as never)).toHaveProperty('sent', [])
  })

  it('never throws, and never links to localhost from the live app', async () => {
    send.mockRejectedValueOnce(new Error('down'))
    expect(await emailWelcome(shop)).toBe('failed')
    emailSoon(async () => Promise.reject(new Error('down')))
    await expect(soon.work[0]!()).resolves.toBeUndefined()
    vi.stubEnv('NODE_ENV', 'production')
    send.mockClear()
    expect(await emailWelcome(shop)).toBe('failed')
    expect(send).not.toHaveBeenCalled()
    vi.unstubAllEnvs()
  })

  it('emails a saved store invite, and nothing when there is none', async () => {
    db.client = database({
      tenant_invites: {
        data: {
          id: 'i1',
          email: 'ana@example.com',
          role: 'staff',
          expires_at: '2027-01-09T00:00:00Z',
          tenants: { name: 'Cedar Lane' }
        }
      }
    })
    const ask = () =>
      emailStoreInvite({ store: 's1', invite: 'i1' }, { staff: 'Staff' })
    expect(await ask()).toBe('sent')
    expect(send.mock.calls[0]![0]).toMatchObject({
      to: 'ana@example.com',
      subject: 'You are invited to Cedar Lane on GROS'
    })
    db.client = database({})
    expect(await ask()).toBe('failed')
  })

  it('answers the person who asked, unless they left the store', async () => {
    const ticket = {
      data: { subject: 'Time?', creator_id: 'u1', tenant_id: 's1', revision: 2 }
    }
    db.client = database({
      support_tickets: ticket,
      tenant_memberships: { data: { id: 'm1' } }
    })
    const ask = () => emailSupportAnswer({ ticket: 't1', reply: 'At nine.' })
    expect(await ask()).toBe('sent')
    expect(send.mock.calls[0]![0].to).toBe('u1@example.com')
    send.mockClear()
    db.client = database({ support_tickets: ticket })
    expect(await ask()).toBe('failed')
    expect(send).not.toHaveBeenCalled()
  })

  it('tells each admin, until a store has written too much today', async () => {
    const admins = { data: [{ profile_id: 'a1' }, { profile_id: 'a2' }] }
    const ask = () =>
      emailAdmins({ from: 'store', storeId: 's1', who: 'Cedar', message: 'Hi' })
    db.client = database({
      platform_admins: admins,
      support_messages: { count: 1 }
    })
    expect(await ask()).toBe('sent')
    expect(send).toHaveBeenCalledTimes(2)
    send.mockClear()
    db.client = database({
      platform_admins: admins,
      support_messages: { count: 21 }
    })
    expect(await ask()).toBe('failed')
    expect(send).not.toHaveBeenCalled()
  })
})

describe('notices', () => {
  const claimed = {
    tenantId: 's1',
    recipientId: 'u1',
    template: 'plan_ready',
    idempotencyKey: 'n1',
    message: 'Your 15-day plan is ready',
    href: 'https://bad.example'
  }
  const rows = { tenants: { data: { name: 'Cedar Lane' } } }

  it('go to the owner, and open only pages of the app', async () => {
    const mailer = noticeMailer(database(rows) as never)
    expect(await mailer.deliver(claimed)).toMatchObject({ simulated: false })
    const email = send.mock.calls[0]![0]
    expect(email).toMatchObject({
      to: 'u1@example.com',
      subject: 'Your 15-day plan is ready',
      idempotencyKey: 'notice-n1'
    })
    expect(email.html).not.toContain('bad.example')
  })

  it('throw when nothing went out, so the sweep gives them back', async () => {
    const unconfirmed = noticeMailer(database(rows, false) as never)
    await expect(unconfirmed.deliver(claimed)).rejects.toThrow()
    send.mockResolvedValue(false)
    const mailer = noticeMailer(database(rows) as never)
    await expect(mailer.deliver(claimed)).rejects.toThrow()
  })
})
