import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { runSignupRetry, waitingWords } from './signup-retry'
import type { PopupSubscriber } from './subscribe'

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const signup = (n: number) => ({
  id: id(n),
  tenantId: id(8),
  popupId: id(9),
  email: `a${n}@example.com`,
  phone: null,
  smsConsent: false,
  listId: 'LIST1',
  answers: []
})

const rpc = vi.fn()
const db = { rpc } as never
const later = () => ({ deadline: Date.now() + 5_000, on: true })

beforeEach(() => rpc.mockReset())

function answers(batches: unknown[][], waiting: unknown[] = []) {
  rpc.mockImplementation(async (fn: string) => {
    if (fn === 'claim_popup_signups')
      return { data: batches.shift() ?? [], error: null }
    if (fn === 'popup_signups_waiting') return { data: waiting, error: null }
    return { data: true, error: null }
  })
}

describe('sign-ups that wait for Klaviyo (POP-UX-201)', () => {
  it('sends every claimed one and records what really happened', async () => {
    answers([[signup(1), signup(2)]])
    const subscriber: PopupSubscriber = {
      subscribe: vi.fn(async (s) =>
        s.email === 'a1@example.com'
          ? ({ state: 'requested', detail: 'Sent.' } as const)
          : ({ state: 'failed', detail: 'No.', retryable: true } as const)
      )
    }
    const result = await runSignupRetry(db, { ...later(), subscriber })
    expect(result).toEqual({ tried: 2, sent: 1, alerts: 0 })
    expect(rpc).toHaveBeenCalledWith('finish_popup_signup', {
      signup: id(1),
      state: 'requested',
      detail: 'Sent.'
    })
    expect(rpc).toHaveBeenCalledWith('finish_popup_signup', {
      signup: id(2),
      state: 'failed',
      detail: 'No.'
    })
  })

  it('tells the owner while some wait, and closes the alert when none do', async () => {
    answers(
      [],
      [
        { tenantId: id(8), popupId: id(1), waiting: 38, connected: false },
        { tenantId: id(8), popupId: id(2), waiting: 0, connected: true }
      ]
    )
    const result = await runSignupRetry(db, later())
    expect(result.alerts).toBe(1)
    expect(rpc).toHaveBeenCalledWith(
      'raise_popup_alert',
      expect.objectContaining({
        popup: id(1),
        alert_kind: 'signups_waiting',
        words: waitingWords(38, false)
      })
    )
    expect(rpc).toHaveBeenCalledWith('resolve_popup_alerts', {
      popup: id(2),
      kinds: ['signups_waiting']
    })
  })

  it('does nothing in sample mode or while Klaviyo writes are locked', async () => {
    expect(
      await runSignupRetry(db, { deadline: Date.now() + 5_000, on: false })
    ).toEqual({ tried: 0, sent: 0, alerts: 0 })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('never throws when the database does not answer', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'down' } })
    await expect(runSignupRetry(db, later())).resolves.toMatchObject({
      sent: 0
    })
  })

  it('speaks of one email and of many', () => {
    expect(waitingWords(1, false)).toContain('1 new email is safe in GROS')
    expect(waitingWords(38, true)).toContain('38 new emails did not reach')
    expect(waitingWords(99999, true).length).toBeLessThanOrEqual(300)
  })
})
