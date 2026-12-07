// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { ProviderFault } from '@/features/integrations/failures'
import { runGuidelinesReadings } from './run'

const job = (id: string) => ({
  id,
  tenant_id: '11111111-1111-4111-8111-111111111111',
  lease_token: `lease-${id}`
})

function db(claims: unknown[]) {
  const rpc = vi.fn(async (fn: string) => {
    if (fn === 'claim_guidelines_reading') {
      const next = claims.shift()
      if (next && typeof next === 'object' && 'error' in next) return next
      return { data: next ? [next] : [], error: null }
    }
    return { data: null, error: null }
  })
  return { db: { rpc } as never, rpc }
}

describe('the guidelines readers’ run (BDI-004b)', () => {
  it('reads each waiting job until none is left', async () => {
    const { db: client, rpc } = db([job('a'), job('b')])
    const read = vi.fn(async () => ({}))
    expect(
      await runGuidelinesReadings(client, {
        env: {} as NodeJS.ProcessEnv,
        read
      })
    ).toEqual({
      state: 'done',
      reads: 2,
      failed: 0
    })
    expect(read).toHaveBeenCalledTimes(2)
    expect(rpc).toHaveBeenCalledTimes(3)
  })

  it('records a failed read on its job and goes on', async () => {
    const { db: client, rpc } = db([job('a'), job('b')])
    const read = vi
      .fn()
      .mockRejectedValueOnce(new ProviderFault('transient'))
      .mockResolvedValueOnce({})
    expect(
      await runGuidelinesReadings(client, {
        env: {} as NodeJS.ProcessEnv,
        read
      })
    ).toEqual({
      state: 'done',
      reads: 1,
      failed: 1
    })
    expect(rpc).toHaveBeenCalledWith('fail_job', {
      job: 'a',
      lease: 'lease-a',
      failure: 'transient'
    })
  })

  it('claims a read only while all its files still fit in the route’s time', async () => {
    const { db: client, rpc } = db([job('a'), job('b')])
    let clock = 0
    const read = vi.fn(async () => {
      clock += 30_000
    })
    expect(
      await runGuidelinesReadings(client, {
        env: {} as NodeJS.ProcessEnv,
        now: () => clock,
        read
      })
    ).toMatchObject({ reads: 1 })
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('never throws: a failed claim ends the run with its code', async () => {
    const { db: client } = db([{ data: null, error: { code: '42501' } }])
    expect(
      await runGuidelinesReadings(client, { env: {} as NodeJS.ProcessEnv })
    ).toEqual({
      state: 'failed',
      code: '42501'
    })
  })
})
