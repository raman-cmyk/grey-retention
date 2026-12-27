import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { klaviyoGate } from './klaviyo-gate'

const live = { KLAVIYO_MODE: 'live' } as unknown as NodeJS.ProcessEnv
function db(
  connection: unknown,
  refused: unknown[] = [],
  error: unknown = null
) {
  const table = (rows: unknown) => {
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'like', 'gt']) q[m] = () => q
    q.limit = async () => ({ data: rows, error: null })
    q.maybeSingle = async () => ({ data: rows, error })
    return q
  }
  return {
    from: (t: string) => table(t === 'popup_signups' ? refused : connection)
  } as never
}
const connected = {
  status: 'connected',
  mode: 'live',
  updated_at: '2026-12-01'
}

describe('the popup builder and Klaviyo (POP-UX-201)', () => {
  it('is open while Klaviyo works', async () => {
    expect(await klaviyoGate(db(connected), 't', live)).toBe('open')
  })
  it('closes without a connection or once the key stopped working', async () => {
    expect(await klaviyoGate(db(null), 't', live)).toBe('closed')
    expect(
      await klaviyoGate(db({ ...connected, status: 'disconnected' }), 't', live)
    ).toBe('closed')
    expect(await klaviyoGate(db(connected, [{ id: 1 }]), 't', live)).toBe(
      'closed'
    )
  })
  it('never locks anyone out on a failed read or in sample mode', async () => {
    expect(await klaviyoGate(db(null, [], { code: 'x' }), 't', live)).toBe(
      'open'
    )
    expect(await klaviyoGate(db(null), 't', {} as never)).toBe('open')
  })
})
