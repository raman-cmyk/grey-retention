// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { waitForPictures } from './picture-wait'

const build = '44444444-4444-4444-8444-444444444444'
const lease = '22222222-2222-4222-8222-222222222222'

type Answer = { data: unknown; error: null | Record<string, string> }
/** A database that answers each RPC and query with `answer`, recording calls. */
function database(answer: Answer) {
  const calls: unknown[][] = []
  const query = {
    select: (...a: unknown[]) => (calls.push(['select', ...a]), query),
    eq: (...a: unknown[]) => (calls.push(['eq', ...a]), query),
    gt: (...a: unknown[]) => (calls.push(['gt', ...a]), query),
    not: (...a: unknown[]) => (calls.push(['not', ...a]), query),
    order: (...a: unknown[]) => (calls.push(['order', ...a]), query),
    limit: async (...a: unknown[]) => (calls.push(['limit', ...a]), answer)
  }
  return {
    calls,
    rpc: vi.fn(async (...a: unknown[]) => (calls.push(['rpc', ...a]), answer)),
    from: (table: string) => (calls.push(['from', table]), query)
  }
}
type Fake = ReturnType<typeof database>
const db = (d: Fake) => d as unknown as Parameters<typeof waitForPictures>[0]

describe('waiting for the pictures', () => {
  const wait = (d: Fake, seconds = 600.4) =>
    waitForPictures(db(d), { build, lease, work: { round: 1 }, seconds })

  it('saves the work and waits whole seconds under the lease', async () => {
    const d = database({ data: 2, error: null })
    expect(await wait(d)).toEqual({ ok: true, waits: 2 })
    expect(d.calls).toEqual([
      [
        'rpc',
        'wait_email_round',
        { build, lease, work: { round: 1 }, seconds: 600 }
      ]
    ])
  })

  it('keeps the wait within 1 minute to 1 hour, and never sends a time that is not a number', async () => {
    for (const [asked, sent] of [
      [30, 60],
      [5_000, 3_600]
    ]) {
      const d = database({ data: 1, error: null })
      await wait(d, asked)
      expect(d.calls[0][2]).toMatchObject({ seconds: sent })
    }
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const d = database({ data: 1, error: null })
      await expect(wait(d, bad)).rejects.toThrow(
        'A wait needs a number of seconds'
      )
      expect(d.calls).toEqual([])
    }
  })

  it('says why it could not wait: the claim is gone, the wrong step, too many waits, refused work', async () => {
    expect(
      await wait(database({ data: null, error: { code: 'PT409' } }))
    ).toEqual({ ok: false, reason: 'lease' })
    expect(
      await wait(
        database({
          data: null,
          error: { code: 'PT409', details: 'not_design_step' }
        })
      )
    ).toEqual({ ok: false, reason: 'step' })
    expect(
      await wait(
        database({
          data: null,
          error: { code: '22023', details: 'too_many_waits' }
        })
      )
    ).toEqual({ ok: false, reason: 'too_many' })
    expect(
      await wait(database({ data: null, error: { code: '22023' } }))
    ).toEqual({ ok: false, reason: 'refused' })
    await expect(
      wait(database({ data: null, error: { code: 'XX000' } }))
    ).rejects.toMatchObject({ code: 'XX000' })
  })
})
