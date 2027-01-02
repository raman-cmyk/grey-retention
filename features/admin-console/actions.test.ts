import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
class Redirected extends Error {}
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Redirected(to)
  }
}))
const auth = vi.hoisted(() => ({ requireRequestContext: vi.fn() }))
const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
const env = vi.hoisted(() => ({ values: { AUTH_MODE: 'supabase' } }))
vi.mock('@/features/auth/application/request-context', () => auth)
vi.mock('@/lib/supabase/server', () => supabase)
vi.mock('@/lib/env/server', () => ({ getServerEnvironment: () => env.values }))

import {
  addMember,
  changeAdmin,
  changeInvite,
  changeMember,
  createStore,
  inviteAdmin,
  setAiDailyCap,
  setUserStatus,
  updateStore
} from './actions'

const store = '00000000-0000-4000-8000-000000000101'
const other = '00000000-0000-4000-8000-000000000777'
const form = (values: Record<string, string>) => {
  const data = new FormData()
  for (const [k, v] of Object.entries(values)) data.set(k, v)
  return data
}

let rpc: ReturnType<typeof vi.fn>
beforeEach(() => {
  env.values = { AUTH_MODE: 'supabase' }
  auth.requireRequestContext.mockResolvedValue({
    kind: 'admin',
    adminRole: 'super_admin'
  })
  rpc = vi.fn(async () => ({ data: null, error: null }))
  supabase.createClient.mockResolvedValue({ rpc })
})
afterEach(() => vi.clearAllMocks())

describe('the admin console actions (ADM-CONSOLE)', () => {
  it('checks the admin session before reading anything', async () => {
    auth.requireRequestContext.mockRejectedValue(new Redirected('/admin/login'))
    await expect(
      inviteAdmin({}, form({ email: 'a@b.test', role: 'admin' }))
    ).rejects.toBeInstanceOf(Redirected)
    expect(auth.requireRequestContext).toHaveBeenCalledWith('admin')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('invites an admin with a clean address and says no email was sent', async () => {
    rpc.mockResolvedValue({ data: other, error: null })
    const r = await inviteAdmin(
      {},
      form({ email: ' Ops@Example.TEST ', role: 'super_admin' })
    )
    expect(rpc).toHaveBeenCalledWith('invite_platform_admin', {
      email: 'ops@example.test',
      role: 'super_admin'
    })
    expect(r.message).toMatch(
      /^Invite saved for ops@example.test as Super admin\. Email sending is not switched on/
    )
  })

  it('refuses bad input before the database', async () => {
    expect(
      (await inviteAdmin({}, form({ email: 'nope', role: 'admin' }))).error
    ).toBe('Write a full email address.')
    expect(
      (await inviteAdmin({}, form({ email: 'a@b.test', role: 'owner' }))).error
    ).toBe('Choose a role.')
    expect(
      (
        await createStore(
          {},
          form({ name: 'Shop', slug: 'Not OK', owner: 'a@b.test' })
        )
      ).error
    ).toMatch(/lowercase letters/)
    expect(
      (
        await createStore(
          {},
          form({
            name: 'Shop',
            slug: 'shop',
            timezone: 'Mars/Base',
            owner: 'a@b.test'
          })
        )
      ).error
    ).toMatch(/time zone/)
    expect(
      (
        await changeAdmin(
          {},
          form({ profile: 'x', role: 'admin', active: 'true' })
        )
      ).error
    ).toBe('Reload the page and try again.')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('says the database refusals in words', async () => {
    const refuse = (code: string, message: string) =>
      rpc.mockResolvedValueOnce({ data: null, error: { code, message } })
    refuse('PT409', 'The last super admin must stay')
    expect(
      (
        await changeAdmin(
          {},
          form({ profile: other, role: 'admin', active: 'false' })
        )
      ).error
    ).toBe('There must always be one active super admin.')
    refuse('42501', 'Super admin required')
    expect(
      (await setUserStatus({}, form({ person: other, status: 'inactive' })))
        .error
    ).toBe('Only a super admin can do this.')
    refuse('PT409', 'Every store needs an active owner')
    expect(
      (
        await changeMember(
          {},
          form({ membership: other, role: 'staff', status: 'active', store })
        )
      ).error
    ).toBe('Every store needs one active owner. Add another owner first.')
    refuse('PT409', 'Store address taken')
    expect(
      (
        await createStore(
          {},
          form({ name: 'Shop', slug: 'shop', owner: 'a@b.test' })
        )
      ).error
    ).toBe('That store address is taken. Choose another.')
  })

  it('opens the new store after creating it', async () => {
    rpc.mockResolvedValueOnce({ data: store, error: null })
    await expect(
      createStore(
        {},
        form({
          name: ' Shop ',
          slug: 'shop',
          timezone: 'Europe/London',
          owner: 'Owner@Shop.test'
        })
      )
    ).rejects.toThrow(`/admin/clients/${store}?created=1`)
    expect(rpc).toHaveBeenCalledWith('admin_create_store', {
      name: 'Shop',
      slug: 'shop',
      timezone: 'Europe/London',
      owner_email: 'owner@shop.test'
    })
  })

  it('tells an added person from an invited one', async () => {
    rpc.mockResolvedValueOnce({ data: 'added', error: null })
    expect(
      (await addMember({}, form({ store, email: 'a@b.test', role: 'admin' })))
        .message
    ).toBe('a@b.test is now Manager of this store.')
    rpc.mockResolvedValueOnce({ data: 'invited', error: null })
    expect(
      (await addMember({}, form({ store, email: 'c@d.test', role: 'staff' })))
        .message
    ).toMatch(/^Invite saved for c@d.test as Staff\./)
  })

  it('passes the right arguments to the store and invite commands', async () => {
    await updateStore(
      {},
      form({ store, name: 'Shop', timezone: 'UTC', status: 'paused' })
    )
    expect(rpc).toHaveBeenLastCalledWith('admin_update_store', {
      store,
      name: 'Shop',
      timezone: 'UTC',
      status: 'paused'
    })
    await changeInvite({}, form({ invite: other, renew: 'false', store }))
    expect(rpc).toHaveBeenLastCalledWith('admin_change_invite', {
      invite: other,
      renew: false
    })
  })

  it('never writes in the demo mode', async () => {
    env.values = { AUTH_MODE: 'demo' }
    expect(
      (await setUserStatus({}, form({ person: other, status: 'inactive' })))
        .error
    ).toBe('Please sign in again.')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('saves the AI cap in micro-dollars, whole cents only', async () => {
    const r = await setAiDailyCap({}, form({ dollars: ' $1,000 ' }))
    expect(rpc).toHaveBeenCalledWith('admin_set_ai_daily_cap', {
      cap: 1_000_000_000
    })
    expect(r.message).toContain('$1000.00 a day')
    rpc.mockClear()
    await setAiDailyCap({}, form({ dollars: '2.5' }))
    expect(rpc).toHaveBeenCalledWith('admin_set_ai_daily_cap', {
      cap: 2_500_000
    })
    rpc.mockClear()
    await setAiDailyCap({}, form({ dollars: '0.29' }))
    expect(rpc).toHaveBeenCalledWith('admin_set_ai_daily_cap', { cap: 290_000 })
  })

  it('refuses a cap it cannot save before asking the database', async () => {
    for (const dollars of ['', 'abc', '-1', '0.005', '2.505', '1000.01']) {
      const r = await setAiDailyCap({}, form({ dollars }))
      expect(r.error, dollars).toBeTruthy()
    }
    expect(rpc).not.toHaveBeenCalled()
  })

  it('checks the session for the cap and says when a plain admin is refused', async () => {
    env.values = { AUTH_MODE: 'demo' }
    expect((await setAiDailyCap({}, form({ dollars: '1' }))).error).toBe(
      'Please sign in again.'
    )
    env.values = { AUTH_MODE: 'supabase' }
    rpc.mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'Super admin required' }
    })
    expect((await setAiDailyCap({}, form({ dollars: '1' }))).error).toBe(
      'Only a super admin can do this.'
    )
  })
})
