// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  context: vi.fn(),
  mode: 'supabase',
  service: vi.fn(),
  check: vi.fn(),
  revalidate: vi.fn(),
  last: vi.fn(),
  eq: vi.fn()
}))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidate }))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: m.context
}))
vi.mock('@/lib/env/server', () => ({
  getServerEnvironment: () => ({ AUTH_MODE: m.mode })
}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: m.service }))
vi.mock('@/features/popups/data', () => ({ untyped: (db: unknown) => db }))
vi.mock('./check', () => ({ checkNeeds: m.check }))
import { checkNeedsNow } from './actions'

const db = {
  from: () => ({
    select: () => ({
      eq: (...args: unknown[]) => {
        m.eq(...args)
        return { maybeSingle: m.last }
      }
    })
  })
}
const need = (state: string, unread = false) => ({ state, unread, stops: [] })
beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  m.mode = 'supabase'
  m.context.mockResolvedValue({ tenantId: 't1', tenantRole: 'owner' })
  m.service.mockReturnValue(db)
  m.last.mockResolvedValue({ data: null, error: null })
  m.check.mockResolvedValue({ needs: [need('ready')], told: [] })
})

describe('checkNeedsNow', () => {
  it('checks the signed-in workspace and refreshes the pages', async () => {
    m.context.mockResolvedValue({ tenantId: 't1', tenantRole: 'admin' })
    expect(await checkNeedsNow()).toEqual({
      ok: true,
      message: 'Checked. Nothing needs you.'
    })
    expect(m.context).toHaveBeenCalledWith('client')
    expect(m.eq).toHaveBeenCalledWith('tenant_id', 't1')
    expect(m.check).toHaveBeenCalledWith(db, 't1')
    expect(m.revalidate.mock.calls).toEqual([['/brand/needs'], ['/home']])
  })
  it('says what is left, and what could not be read', async () => {
    m.check.mockResolvedValue({
      needs: [need('needs_you'), need('stand_in')]
    })
    expect(await checkNeedsNow()).toMatchObject({
      message: 'Checked. 1 needs you.'
    })
    m.check.mockResolvedValue({ needs: [need('checking', true)] })
    expect(await checkNeedsNow()).toMatchObject({
      message: 'Checked. 1 could not be read just now.'
    })
  })
  it('refuses staff before any privileged read', async () => {
    m.context.mockResolvedValue({ tenantId: 't1', tenantRole: 'staff' })
    expect(await checkNeedsNow()).toMatchObject({ ok: false })
    expect(m.service).not.toHaveBeenCalled()
  })
  it('refuses the demo', async () => {
    m.mode = 'demo'
    expect(await checkNeedsNow()).toEqual({
      ok: false,
      error: 'Please sign in again.'
    })
    expect(m.service).not.toHaveBeenCalled()
  })
  it('waits half a minute between checks', async () => {
    const seconds = (n: number) => ({
      data: { checked_at: new Date(Date.now() - n * 1000).toISOString() },
      error: null
    })
    m.last.mockResolvedValue(seconds(10))
    expect(await checkNeedsNow()).toEqual({
      ok: false,
      error: 'GROS just checked. Wait half a minute, then try again.'
    })
    expect(m.check).not.toHaveBeenCalled()
    m.last.mockResolvedValue(seconds(31))
    expect(await checkNeedsNow()).toMatchObject({ ok: true })
  })
  it('answers in plain words when the check fails or the server is not set up', async () => {
    const failed = {
      ok: false,
      error: 'GROS could not check just now. Try again in a minute.'
    }
    m.check.mockRejectedValue(new Error('secret detail'))
    expect(await checkNeedsNow()).toEqual(failed)
    m.last.mockResolvedValue({ data: null, error: { code: '42501' } })
    expect(await checkNeedsNow()).toEqual(failed)
    m.service.mockReturnValue(null)
    expect(await checkNeedsNow()).toEqual(failed)
    expect(m.revalidate).not.toHaveBeenCalled()
  })
})
