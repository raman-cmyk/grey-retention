import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const auth = vi.hoisted(() => ({ requireRequestContext: vi.fn() }))
const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => auth)
vi.mock('@/lib/supabase/server', () => supabase)
const sync = vi.hoisted(() => ({
  runInboxStep: vi.fn(),
  pollWhileMore: vi.fn(),
  createServiceClient: vi.fn(),
  config: { ready: true, transport: { kind: 'gmail_imap' } }
}))
vi.mock('../step', () => ({
  runInboxStep: sync.runInboxStep,
  pollWhileMore: sync.pollWhileMore,
  syncNowPollMs: 30_000,
  syncNowStepMs: 50_000
}))
vi.mock('../config', () => ({ inboxConfig: () => sync.config }))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: sync.createServiceClient
}))

import { revalidatePath } from 'next/cache'
import { inboxAdminAction } from './actions'

const task = '00000000-0000-4000-8000-000000000a01'
const brand = '00000000-0000-4000-8000-000000000b01'
const message = '00000000-0000-4000-8000-000000000c01'
const form = (values: Record<string, string>) => {
  const data = new FormData()
  for (const [k, v] of Object.entries(values)) data.set(k, v)
  return data
}
let rpc: ReturnType<typeof vi.fn>
beforeEach(() => {
  auth.requireRequestContext.mockResolvedValue({ kind: 'admin' })
  rpc = vi.fn(async (name: string) =>
    name === 'admin_assign_sender'
      ? { data: 2, error: null }
      : { data: null, error: null }
  )
  supabase.createClient.mockResolvedValue({ rpc })
})
afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllEnvs()
})

describe('inboxAdminAction', () => {
  it('refuses anyone who is not a platform admin before touching the database', async () => {
    // Owners and staff have a client session, not an admin one: the admin
    // surface sends them to its login page.
    auth.requireRequestContext.mockRejectedValue(new Error('NEXT_REDIRECT'))
    await expect(
      inboxAdminAction(
        {},
        form({ kind: 'resolve_task', task, outcome: 'resolved' })
      )
    ).rejects.toThrow('NEXT_REDIRECT')
    expect(auth.requireRequestContext).toHaveBeenCalledWith('admin')
    expect(supabase.createClient).not.toHaveBeenCalled()
  })

  it('marks a task done, or dismisses it, with an optional note', async () => {
    expect(
      await inboxAdminAction(
        {},
        form({
          kind: 'resolve_task',
          task,
          outcome: 'resolved',
          note: ' Signed up again '
        })
      )
    ).toEqual({ message: 'Marked as done.' })
    expect(rpc).toHaveBeenCalledWith('resolve_ops_task', {
      task,
      outcome: 'resolved',
      note: 'Signed up again'
    })
    expect(
      await inboxAdminAction(
        {},
        form({ kind: 'resolve_task', task, outcome: 'dismissed' })
      )
    ).toEqual({ message: 'Dismissed.' })
    expect(rpc).toHaveBeenLastCalledWith('resolve_ops_task', {
      task,
      outcome: 'dismissed',
      note: undefined
    })
    expect(revalidatePath).toHaveBeenCalledWith('/admin/inbox')
  })

  it('assigns a sender to a brand and says how many emails moved', async () => {
    expect(
      await inboxAdminAction(
        {},
        form({ kind: 'assign_sender', sender: 'Mail.Northwind.COM', brand })
      )
    ).toEqual({
      message:
        'Assigned 2 emails. New emails from mail.northwind.com go to this brand from now on.'
    })
    expect(rpc).toHaveBeenCalledWith('admin_assign_sender', {
      sender: 'mail.northwind.com',
      brand
    })
  })

  it('assigns one email to a brand', async () => {
    expect(
      await inboxAdminAction(
        {},
        form({ kind: 'assign_message', message, brand })
      )
    ).toEqual({ message: 'Assigned.' })
    expect(rpc).toHaveBeenCalledWith('admin_assign_inbox_message', {
      message,
      brand
    })
  })

  it('saves a brand with its sender domains', async () => {
    expect(
      await inboxAdminAction(
        {},
        form({
          kind: 'save_brand',
          domain: 'Northwind.com',
          alias: 'Northwind',
          name: 'Northwind Outdoor',
          niche: 'apparel',
          senders: 'mail.northwind.com, News.Northwind.com'
        })
      )
    ).toEqual({ message: 'Saved Northwind Outdoor.' })
    expect(rpc).toHaveBeenCalledWith('admin_save_inbox_brand', {
      brand_domain: 'northwind.com',
      alias: 'northwind',
      name: 'Northwind Outdoor',
      brand_niche: 'apparel',
      senders: ['mail.northwind.com', 'news.northwind.com']
    })
  })

  it('refuses bad input without calling the database', async () => {
    const bad: Record<string, string>[] = [
      { kind: 'resolve_task', task: 'not-a-uuid', outcome: 'resolved' },
      { kind: 'resolve_task', task, outcome: 'deleted' },
      { kind: 'assign_sender', sender: 'not a domain', brand },
      {
        kind: 'save_brand',
        domain: 'northwind.com',
        alias: '-bad',
        name: 'N',
        niche: 'x'
      },
      { kind: 'drop_everything' }
    ]
    for (const values of bad)
      expect(await inboxAdminAction({}, form(values))).toEqual({
        error: 'Check the fields and try again.'
      })
    expect(
      await inboxAdminAction(
        {},
        form({
          kind: 'save_brand',
          domain: 'northwind.com',
          alias: 'northwind',
          name: 'N',
          niche: 'x',
          senders: Array.from({ length: 11 }, (_, i) => `s${i}.n.com`).join(',')
        })
      )
    ).toEqual({ error: 'At most 10 sender domains.' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('says in plain words what the database refused', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: '42501', message: 'Platform operator required' }
    })
    expect(
      await inboxAdminAction(
        {},
        form({ kind: 'resolve_task', task, outcome: 'resolved' })
      )
    ).toEqual({ error: 'Only platform admins can do this.' })
    rpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: 'PT409',
        message: 'This sender already belongs to another brand'
      }
    })
    expect(
      await inboxAdminAction(
        {},
        form({ kind: 'assign_sender', sender: 'mail.northwind.com', brand })
      )
    ).toEqual({ error: 'This sender already belongs to another brand.' })
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'XX000', message: 'internal detail' }
    })
    expect(
      await inboxAdminAction(
        {},
        form({ kind: 'assign_message', message, brand })
      )
    ).toEqual({ error: 'That did not work. Reload the page and try again.' })
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('needs a real database session (not the demo login)', async () => {
    vi.stubEnv('AUTH_MODE', 'demo')
    expect(
      await inboxAdminAction(
        {},
        form({ kind: 'resolve_task', task, outcome: 'resolved' })
      )
    ).toEqual({ error: 'Supabase authentication required.' })
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('inboxAdminAction: competitor tools (GROS-INS-003)', () => {
  const email = '00000000-0000-4000-8000-000000000e01'

  it('reads the inbox now with the server’s client, only after the admin check', async () => {
    const service = { service: true }
    sync.createServiceClient.mockReturnValue(service)
    sync.runInboxStep.mockResolvedValue({
      transport: 'gmail_imap',
      ready: true,
      synthetic: false,
      run: {
        state: 'done',
        recorded: 3,
        duplicates: 0,
        unassigned: 1,
        skipped: 0,
        more: false
      },
      assets: null,
      labels: null,
      variants: null,
      confirms: null
    })
    expect(await inboxAdminAction({}, form({ kind: 'sync_now' }))).toEqual({
      message:
        'Read the inbox: 3 emails new. 1 email from senders with no brand yet (see the sender list).'
    })
    expect(sync.runInboxStep).toHaveBeenCalledWith(service, sync.config, {
      timeoutMs: 50_000,
      poll: expect.any(Function)
    })
    // Its poll reads again while more is waiting, for up to 30 seconds.
    const poll = sync.runInboxStep.mock.calls[0][2].poll
    const before = Date.now()
    await poll('db', 'transport')
    const [d, t, until] = sync.pollWhileMore.mock.calls[0]
    expect([d, t]).toEqual(['db', 'transport'])
    expect(until).toBeGreaterThanOrEqual(before + 30_000)
    expect(until).toBeLessThanOrEqual(Date.now() + 30_000)
    expect(revalidatePath).toHaveBeenCalledWith('/admin/inbox')
    auth.requireRequestContext.mockRejectedValue(new Error('NEXT_REDIRECT'))
    sync.runInboxStep.mockClear()
    await expect(
      inboxAdminAction({}, form({ kind: 'sync_now' }))
    ).rejects.toThrow('NEXT_REDIRECT')
    expect(sync.runInboxStep).not.toHaveBeenCalled()
  })

  it('corrects Design or Text, or puts the rule back', async () => {
    expect(
      await inboxAdminAction(
        {},
        form({ kind: 'email_format', email, format: 'text' })
      )
    ).toEqual({ message: 'Saved: stores see it as Text.' })
    expect(rpc).toHaveBeenCalledWith('admin_set_email_format', {
      email,
      format: 'text'
    })
    expect(
      await inboxAdminAction(
        {},
        form({ kind: 'email_format', email, format: 'rule' })
      )
    ).toEqual({ message: 'Back to the rule.' })
    expect(rpc).toHaveBeenLastCalledWith('admin_set_email_format', {
      email,
      format: null
    })
    expect(
      await inboxAdminAction(
        {},
        form({ kind: 'email_format', email, format: 'banner' })
      )
    ).toEqual({ error: 'Check the fields and try again.' })
  })

  it('picks an email with why, unpicks it, and needs the reason', async () => {
    expect(
      await inboxAdminAction(
        {},
        form({ kind: 'best_pick', email, note: '  One offer, one button.  ' })
      )
    ).toEqual({
      message: 'Saved as a best pick. Every store sees it with your reason.'
    })
    expect(rpc).toHaveBeenCalledWith('admin_set_best_pick', {
      email,
      note: 'One offer, one button.'
    })
    for (const note of ['   ', 'x'.repeat(201)])
      expect(
        await inboxAdminAction({}, form({ kind: 'best_pick', email, note }))
      ).toEqual({ error: 'Check the fields and try again.' })
    expect(await inboxAdminAction({}, form({ kind: 'unpick', email }))).toEqual(
      { message: 'No longer a best pick.' }
    )
    expect(rpc).toHaveBeenLastCalledWith('admin_unset_best_pick', { email })
  })

  it('removes an email and restores it, saying the database’s refusal in words', async () => {
    expect(
      await inboxAdminAction(
        {},
        form({ kind: 'email_removed', email, removed: '1' })
      )
    ).toEqual({
      message: 'Removed. No store sees it and no email is built from it.'
    })
    expect(rpc).toHaveBeenCalledWith('admin_set_email_removed', {
      email,
      removed: true
    })
    expect(
      await inboxAdminAction(
        {},
        form({ kind: 'email_removed', email, removed: '0' })
      )
    ).toEqual({ message: 'Restored. Stores see it again.' })
    rpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: 'PT409',
        message: 'This email was removed from Inspiration. Restore it first'
      }
    })
    expect(
      await inboxAdminAction(
        {},
        form({ kind: 'best_pick', email, note: 'Clear hero' })
      )
    ).toEqual({
      error: 'This email was removed from Inspiration. Restore it first.'
    })
  })
})
