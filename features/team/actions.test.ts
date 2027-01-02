import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const auth = vi.hoisted(() => ({ requireRequestContext: vi.fn() }))
const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
const env = vi.hoisted(() => ({ values: { AUTH_MODE: 'supabase' } }))
const mail = vi.hoisted(() => ({ emailSender: vi.fn() }))
vi.mock('@/lib/providers/email', () => mail)
vi.mock('@/features/auth/application/request-context', () => auth)
vi.mock('@/lib/supabase/server', () => supabase)
vi.mock('@/lib/env/server', () => ({ getServerEnvironment: () => env.values }))

import {
  cancelInvite,
  changeMember,
  inviteTeammate,
  resendInvite
} from './actions'

const tenant = '00000000-0000-4000-8000-000000000101'
const member = '00000000-0000-4000-8000-000000000777'
const invite = '00000000-0000-4000-8000-000000000888'
function form(values: Record<string, string>) {
  const data = new FormData()
  for (const [k, v] of Object.entries(values)) data.set(k, v)
  return data
}
const change = {
  id: member,
  updatedAt: '2026-11-06T12:00:00.123456+00:00',
  name: 'Ana Lee',
  change: 'role',
  role: 'admin',
  status: 'active'
}

let rpc: ReturnType<typeof vi.fn>
const signedInAs = (tenantRole: string) =>
  auth.requireRequestContext.mockResolvedValue({
    userId: member,
    tenantId: tenant,
    tenantRole,
    tenantName: 'Cedar Lane'
  })
beforeEach(() => {
  env.values = { AUTH_MODE: 'supabase' }
  signedInAs('owner')
  mail.emailSender.mockReturnValue(null)
  rpc = vi.fn(async (name: string) => ({
    data: name === 'invite_team' ? invite : null,
    error: null
  }))
  supabase.createClient.mockResolvedValue({ rpc })
})
afterEach(() => vi.clearAllMocks())

describe('inviteTeammate', () => {
  it('saves an invite and says no email was sent', async () => {
    const result = await inviteTeammate(
      {},
      form({ email: ' Ana@Example.com ', role: 'admin' })
    )
    expect(result.message).toBe(
      'Invite saved for ana@example.com as Manager. No email was sent: email sending is not switched on yet. Press Copy link and send it to them.'
    )
    expect(rpc).toHaveBeenCalledWith('invite_team', {
      t: tenant,
      email: 'ana@example.com',
      role: 'admin'
    })
  })

  it('lets a manager invite, but refuses staff before reading the form', async () => {
    signedInAs('admin')
    expect(
      (await inviteTeammate({}, form({ email: 'a@b.co', role: 'staff' })))
        .message
    ).toMatch(/Invite saved/)
    signedInAs('staff')
    const data = form({ email: 'a@b.co', role: 'staff' })
    const read = vi.spyOn(data, 'get')
    expect((await inviteTeammate({}, data)).error).toBe(
      'Only the owner or a manager can change the team.'
    )
    expect(read).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('refuses the demo and bad input without saving', async () => {
    env.values = { AUTH_MODE: 'demo' }
    expect(
      (await inviteTeammate({}, form({ email: 'a@b.co', role: 'staff' }))).error
    ).toMatch(/sign in again/)
    env.values = { AUTH_MODE: 'supabase' }
    expect(
      (await inviteTeammate({}, form({ email: 'nope', role: 'staff' }))).error
    ).toBe('Enter an email address like name@company.com.')
    expect(
      (await inviteTeammate({}, form({ email: 'a@b.co', role: 'owner' }))).error
    ).toBe('Choose Staff or Manager.')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('explains duplicates and refusals in plain words', async () => {
    const cases = [
      [{ code: 'PT409', message: 'Already a member' }, /already on the team/],
      [{ code: 'PT409', message: 'Already invited' }, /Use Resend/],
      [{ code: 'PT409', message: 'Deactivated member' }, /Use Reactivate/],
      [
        { code: '42501', message: 'Team administrator required' },
        /Only the owner or a manager/
      ],
      [{ code: '23514' }, /Check the details/],
      [{ code: 'XX000' }, /Nothing was changed/]
    ] as const
    for (const [error, text] of cases) {
      rpc.mockResolvedValueOnce({ data: null, error })
      expect(
        (await inviteTeammate({}, form({ email: 'a@b.co', role: 'staff' })))
          .error
      ).toMatch(text)
    }
  })

  it('marks only the refusals about the address for its field (UI-SETb)', async () => {
    const invite = (email: string, role = 'staff') =>
      inviteTeammate({}, form({ email, role }))
    expect(await invite('nope')).toMatchObject({ field: 'email' })
    expect(await invite('a@b.co', 'owner')).not.toHaveProperty('field')
    for (const message of [
      'Already a member',
      'Already invited',
      'Deactivated member'
    ]) {
      rpc.mockResolvedValueOnce({
        data: null,
        error: { code: 'PT409', message }
      })
      expect(await invite('a@b.co')).toMatchObject({ field: 'email' })
    }
    for (const error of [
      { code: 'PT409', message: 'Stale' },
      { code: '42501', message: 'Team administrator required' },
      { code: 'XX000' }
    ]) {
      rpc.mockResolvedValueOnce({ data: null, error })
      expect(await invite('a@b.co')).not.toHaveProperty('field')
    }
    signedInAs('staff')
    expect(await invite('a@b.co')).toEqual({
      error: 'Only the owner or a manager can change the team.'
    })
    signedInAs('owner')
    env.values = { AUTH_MODE: 'demo' }
    expect(await invite('a@b.co')).toEqual({ error: 'Please sign in again.' })
  })
})

describe('emailing an invite (TEAM-INVITE-001)', () => {
  const send = vi.fn()
  let count: number | null
  beforeEach(() => {
    count = 1
    send.mockReset().mockResolvedValue(true)
    mail.emailSender.mockReturnValue({ send })
    const from = (table: string) => {
      const answer =
        table === 'tenant_invites'
          ? {
              data: {
                email: 'ana@example.com',
                role: 'admin',
                expires_at: '2027-01-06T00:00:00Z'
              },
              error: null
            }
          : { count, error: null }
      const chain: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'or', 'in', 'gte'])
        chain[m] = () => chain
      chain.maybeSingle = async () => answer
      chain.then = (done: (v: unknown) => void) => done(answer)
      return chain
    }
    supabase.createClient.mockResolvedValue({ rpc, from })
  })
  const ask = () =>
    inviteTeammate({}, form({ email: 'ana@example.com', role: 'admin' }))

  it('sends the saved address its sign-up link, and again on Resend', async () => {
    expect((await ask()).message).toBe(
      'Invite emailed to ana@example.com as Manager.'
    )
    expect(send).toHaveBeenCalledWith({
      to: 'ana@example.com',
      subject: 'You are invited to Cedar Lane on GROS',
      html: expect.stringContaining('/signup?email=ana%40example.com"'),
      text: expect.stringContaining('You are invited as Manager.'),
      idempotencyKey: `invite-${invite}-${Date.parse('2027-01-06T00:00:00Z')}`
    })
    expect((await resendInvite({}, form({ id: invite }))).message).toBe(
      'Invite emailed again. It is open for 7 more days.'
    )
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('keeps the invite and says so when the email does not go out', async () => {
    send.mockResolvedValue(false)
    expect((await ask()).message).toMatch(/^Invite saved .*did not go out/)
    send.mockRejectedValue(new Error('down'))
    expect((await ask()).message).toMatch(/^Invite saved .*did not go out/)
  })

  it('stops at the daily limit, and sends nothing when it cannot count', async () => {
    count = 21
    expect((await ask()).message).toMatch(/limit is reached/)
    count = null
    expect((await ask()).message).toMatch(/did not go out/)
    expect(send).not.toHaveBeenCalled()
  })

  it('never emails a link to localhost from the live app', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect((await ask()).message).toMatch(/did not go out/)
    expect(send).not.toHaveBeenCalled()
    vi.unstubAllEnvs()
  })

  it('emails nobody when the invite was refused', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: 'PT409', message: 'Already invited' }
    })
    expect((await ask()).error).toMatch(/already has an invite/)
    expect(send).not.toHaveBeenCalled()
  })
})

describe('resendInvite and cancelInvite', () => {
  it('resend renews the invite, cancel cancels it', async () => {
    expect((await resendInvite({}, form({ id: invite }))).message).toBe(
      'Invite renewed for 7 more days. No email was sent: email sending is not switched on yet. Press Copy link and send it to them.'
    )
    expect(rpc).toHaveBeenLastCalledWith('resend_team_invite', {
      t: tenant,
      invite
    })
    expect((await cancelInvite({}, form({ id: invite }))).message).toBe(
      'Invite cancelled.'
    )
    expect(rpc).toHaveBeenLastCalledWith('revoke_team_invite', {
      t: tenant,
      invite
    })
  })

  it('needs an id, a manager, and says when the invite is gone', async () => {
    expect((await resendInvite({}, form({ id: 'x' }))).error).toBe(
      'Reload the page and try again.'
    )
    signedInAs('staff')
    expect((await cancelInvite({}, form({ id: invite }))).error).toMatch(
      /Only the owner or a manager/
    )
    expect(rpc).not.toHaveBeenCalled()
    signedInAs('owner')
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PT409', message: 'This invite was cancelled or accepted' }
    })
    expect((await cancelInvite({}, form({ id: invite }))).error).toBe(
      'This invite was already cancelled or accepted. Reload the page.'
    )
  })
})

describe('changeMember', () => {
  it('changes a role with the version the person saw', async () => {
    expect((await changeMember({}, form(change))).message).toBe(
      'Ana Lee is now a Manager.'
    )
    expect(rpc).toHaveBeenCalledWith('change_team_member', {
      t: tenant,
      membership: member,
      expected_at: change.updatedAt,
      role: 'admin',
      status: 'active'
    })
  })

  it('deactivates and reactivates', async () => {
    expect(
      (
        await changeMember(
          {},
          form({
            ...change,
            role: 'staff',
            status: 'inactive',
            change: 'deactivate'
          })
        )
      ).message
    ).toBe('Ana Lee was deactivated.')
    expect(
      (
        await changeMember(
          {},
          form({
            ...change,
            role: 'staff',
            status: 'active',
            change: 'reactivate'
          })
        )
      ).message
    ).toBe('Ana Lee was reactivated.')
  })

  it('never makes an owner and refuses staff', async () => {
    expect(
      (await changeMember({}, form({ ...change, role: 'owner' }))).error
    ).toBe('Reload the page and try again.')
    expect(
      (await changeMember({}, form({ ...change, status: 'invited' }))).error
    ).toBe('Reload the page and try again.')
    expect(
      (await changeMember({}, form({ ...change, updatedAt: 'yesterday' })))
        .error
    ).toBe('Reload the page and try again.')
    signedInAs('staff')
    expect((await changeMember({}, form(change))).error).toMatch(
      /Only the owner or a manager/
    )
    expect(rpc).not.toHaveBeenCalled()
  })

  it('explains the owner, self and stale refusals', async () => {
    const cases = [
      [
        { code: '42501', message: "The owner's access cannot be changed here" },
        'The owner’s access cannot be changed here.'
      ],
      [
        { code: '42501', message: 'You cannot change your own access' },
        'You cannot change your own access. Ask the owner.'
      ],
      [
        { code: '42501', message: 'Member unavailable' },
        'This is no longer on your team. Reload the page.'
      ],
      [
        { code: 'PT409', message: 'Membership changed' },
        'Someone changed this in another window. Reload the page and try again.'
      ]
    ] as const
    for (const [error, text] of cases) {
      rpc.mockResolvedValueOnce({ data: null, error })
      expect((await changeMember({}, form(change))).error).toBe(text)
    }
  })
})
