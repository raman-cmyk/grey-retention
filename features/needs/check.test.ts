// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ needs: vi.fn() }))
vi.mock('./read', () => ({ readNeeds: m.needs }))
import {
  breakWords,
  checkNeeds,
  needsBatch,
  needsCheckMs,
  runDailyNeeds
} from './check'
import {
  needDefinitions,
  needKeys,
  type Need,
  type NeedKey,
  type NeedState
} from './registry'

const need = (
  key: NeedKey,
  state: NeedState,
  over: Partial<Need> = {}
): Need => ({
  key,
  ...needDefinitions[key],
  state,
  detail: 'x',
  fix: state === 'ready' ? null : needDefinitions[key].fix,
  unread: false,
  ...over,
  ownerOnly: over.ownerOnly ?? !!needDefinitions[key].ownerOnly
})
const label = (text: string) => ({
  fix: { href: '/home' as never, label: text }
})
const tenants = ['a', 'b', 'c', 'd', 'e']
const far = Date.now() + 10 * 60_000

/** A client whose last saved check is `at`; `rpc` answers the commands. */
const client = (
  rpc: unknown,
  at: string | null = null,
  error: unknown = null
) => {
  const query = {
    select: () => query,
    eq: vi.fn(() => query),
    maybeSingle: vi.fn(async () => ({
      data: error || !at ? null : { checked_at: at },
      error
    }))
  }
  const from = vi.fn(() => query)
  return { db: { from, rpc } as never, from, query }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('breakWords', () => {
  it('says each stop in plain words, short enough and with no code name', () => {
    for (const key of needKeys)
      for (const state of [
        'ready',
        'checking',
        'needs_you',
        'stand_in'
      ] as const) {
        const line = breakWords(need(key, state))
        expect(line.length).toBeGreaterThan(5)
        expect(line.length).toBeLessThan(200)
        expect(line).not.toMatch(/_|undefined|null|—/)
      }
  })
  it('names what happened', () => {
    expect(breakWords(need('klaviyo', 'needs_you'))).toBe(
      'Your Klaviyo key stopped working'
    )
    expect(breakWords(need('klaviyo', 'needs_you', label('Connect')))).toBe(
      'Klaviyo is no longer connected'
    )
    expect(breakWords(need('store_line', 'needs_you'))).toBe(
      'The GROS line is gone from your store'
    )
    expect(breakWords(need('store_line', 'needs_you', label('Check it')))).toBe(
      'GROS stopped hearing from your store'
    )
    expect(breakWords(need('claude', 'needs_you', label('Reconnect')))).toBe(
      'Your Claude sign-in ended'
    )
    expect(breakWords(need('logo', 'stand_in'))).toBe(
      'Your logo is on a stand-in'
    )
  })
})

describe('checkNeeds', () => {
  it('saves what was read and leaves out what was not', async () => {
    m.needs.mockResolvedValue([
      need('klaviyo', 'needs_you'),
      need('photos', 'checking', { unread: true }),
      need('logo', 'ready')
    ])
    const rpc = vi.fn(async () => ({ data: ['klaviyo'], error: null }))
    const { db, from, query } = client(rpc, '2026-12-27T08:00:00Z')
    const out = await checkNeeds(db, 't1')
    expect(out.told).toEqual(['klaviyo'])
    expect(out.needs).toHaveLength(3)
    expect(m.needs).toHaveBeenCalledWith(db, 't1', {
      service: db,
      now: undefined
    })
    expect(rpc).toHaveBeenCalledWith('record_needs', {
      t: 't1',
      results: [
        {
          need: 'klaviyo',
          state: 'needs_you',
          words: 'Your Klaviyo key stopped working'
        },
        { need: 'logo', state: 'ready', words: 'Logo, light and dark: ready' }
      ],
      seen: '2026-12-27T08:00:00Z'
    })
    // The last check is this workspace's, and read before the facts.
    expect(from).toHaveBeenCalledWith('brand_need_checks')
    expect(query.eq).toHaveBeenCalledWith('tenant_id', 't1')
    expect(query.maybeSingle.mock.invocationCallOrder[0]).toBeLessThan(
      m.needs.mock.invocationCallOrder[0]!
    )
  })
  it('says so when no check was ever saved', async () => {
    m.needs.mockResolvedValue([need('logo', 'ready')])
    const rpc = vi.fn(async () => ({ data: [], error: null }))
    await checkNeeds(client(rpc).db, 't1')
    expect(rpc).toHaveBeenCalledWith(
      'record_needs',
      expect.objectContaining({ seen: null })
    )
  })
  it('tells nothing when a newer check was saved meanwhile', async () => {
    m.needs.mockResolvedValue([need('klaviyo', 'needs_you')])
    const rpc = async () => ({ data: null, error: null })
    expect((await checkNeeds(client(rpc).db, 't1')).told).toEqual([])
  })
  it('stops before the facts when the last check cannot be read', async () => {
    const rpc = vi.fn()
    await expect(
      checkNeeds(client(rpc, null, { code: '42501' }).db, 't1')
    ).rejects.toMatchObject({ code: '42501' })
    expect(m.needs).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })
  it('records nothing when nothing could be read', async () => {
    m.needs.mockResolvedValue([need('logo', 'checking', { unread: true })])
    const rpc = vi.fn()
    await expect(checkNeeds(client(rpc).db, 't1')).rejects.toMatchObject({
      code: 'needs_unread'
    })
    expect(rpc).not.toHaveBeenCalled()
  })
  it('fails when the result was not saved', async () => {
    m.needs.mockResolvedValue([need('logo', 'ready')])
    const rpc = async () => ({ data: null, error: { code: '42501' } })
    await expect(checkNeeds(client(rpc).db, 't1')).rejects.toMatchObject({
      code: '42501'
    })
  })
})

describe('runDailyNeeds', () => {
  const service = (queue: string[], claims: number[] = []) =>
    client(async (fn: string, args: { max_rows: number }) => {
      if (fn === 'record_needs') return { data: ['logo'], error: null }
      claims.push(args.max_rows)
      return { data: queue.splice(0, args.max_rows), error: null }
    }).db

  it('goes on after a workspace that fails, with counts only', async () => {
    m.needs.mockImplementation(async (_db: unknown, t: string) => {
      if (t === 'b') throw new Error('broken')
      return [
        need('logo', 'stand_in'),
        need('photos', 'checking', { unread: true })
      ]
    })
    expect(
      await runDailyNeeds(service([...tenants]), { deadline: far })
    ).toEqual({ checked: 4, failed: 1, told: 4, unread: 4 })
  })
  it('gives up on a workspace that hangs, not on the others', async () => {
    vi.useFakeTimers()
    try {
      m.needs.mockImplementation((_db: unknown, t: string) =>
        t === 'a'
          ? new Promise(() => {})
          : Promise.resolve([need('logo', 'ready')])
      )
      const run = runDailyNeeds(service(['a', 'b']), {
        deadline: Date.now() + needsCheckMs
      })
      await vi.advanceTimersByTimeAsync(needsCheckMs)
      expect(await run).toMatchObject({ checked: 1, failed: 1 })
    } finally {
      vi.useRealTimers()
    }
  })
  it('claims nothing it has no time for', async () => {
    m.needs.mockResolvedValue([need('logo', 'ready')])
    let clock = 0
    const claims: number[] = []
    const out = await runDailyNeeds(service([...tenants], claims), {
      deadline: needsCheckMs + 5,
      now: () => (claims.length ? (clock = 10) : clock)
    })
    expect(claims).toEqual([needsBatch])
    expect(out.checked).toBe(needsBatch)
  })
  it('throws when the workspaces could not be claimed', async () => {
    const db = {
      rpc: async () => ({ data: null, error: { code: '42883' } })
    } as never
    await expect(runDailyNeeds(db, { deadline: far })).rejects.toMatchObject({
      code: '42883'
    })
  })
})
