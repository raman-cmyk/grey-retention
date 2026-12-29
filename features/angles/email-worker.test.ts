// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { Ask } from '@/features/intelligence/passes'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { angleTiming, readTenantAngles, runAngleReads } from './email-worker'
import { readPictureWords } from './email-pictures'

vi.mock('./email-pictures', () => ({ readPictureWords: vi.fn() }))

type Row = Record<string, unknown>
const T = '00000000-0000-4000-8000-000000000001'
const T2 = '00000000-0000-4000-8000-000000000002'
const start = Date.parse('2026-12-20T12:00:00Z')

/** The few database calls the reader makes, in memory. */
function fakeDb(tables: Record<string, Row[]>) {
  const query = (table: string) => {
    const rows = (tables[table] ??= [])
    const filters: ((r: Row) => boolean)[] = []
    let patch: Row | null = null
    let max = Infinity
    let single = false
    let sorted = false
    const b = {
      select: () => b,
      order: (k: string) => (k === 'angle_tries' && (sorted = true), b),
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), b),
      in: (k: string, v: unknown[]) => (
        filters.push((r) => v.includes(r[k])),
        b
      ),
      is: (k: string, v: null) => (
        filters.push((r) => (r[k] ?? null) === v),
        b
      ),
      not: (k: string, _: 'is', v: null) => (
        filters.push((r) => (r[k] ?? null) !== v),
        b
      ),
      or: (e: string) => {
        const at = /angles_lease_until\.lt\.(.+)$/.exec(e)?.[1]
        filters.push((r) =>
          at
            ? r.angles_lease_until == null ||
              (r.angles_lease_until as string) < at
            : r.channel == null || r.channel === 'email'
        )
        return b
      },
      limit: (n: number) => ((max = n), b),
      maybeSingle: () => ((single = true), b),
      update: (p: Row) => ((patch = p), b),
      upsert: async (p: Row) => {
        if (!rows.some((r) => r.tenant_id === p.tenant_id)) rows.push({ ...p })
        return { error: null }
      },
      then(resolve: (v: unknown) => void) {
        const match = rows.filter((r) => filters.every((f) => f(r)))
        if (sorted)
          match.sort((x, y) => Number(x.angle_tries) - Number(y.angle_tries))
        if (patch) match.forEach((r) => Object.assign(r, patch))
        const data = match.slice(0, max).map((r) => ({ ...r }))
        resolve({ data: single ? (data[0] ?? null) : data, error: null })
      }
    }
    return b
  }
  type Args = { t: string; emails: Row[]; message_ids?: string[] }
  const rpc = vi.fn(async (_: string, args: Args) => {
    let n = 0
    for (const id of args.message_ids ?? []) {
      const row = tables.klaviyo_campaigns!.find(
        (r) => r.tenant_id === args.t && r.message_id === id
      )
      if (!row || row.angle_read_at) continue
      row.angle_tries = Number(row.angle_tries) + 1
      if (row.angle_tries === 3) row.angle_read_at = 'given up'
      n++
    }
    if (args.message_ids) return { data: n, error: null }
    for (const e of args.emails) {
      const row = tables.klaviyo_campaigns!.find(
        (r) => r.tenant_id === args.t && r.message_id === e.id
      )
      if (!row || row.angle_read_at) continue
      Object.assign(row, { angle_read_at: 'now', words: e.words ?? null })
      n++
    }
    return { data: n, error: null }
  })
  return {
    db: { from: query, rpc } as unknown as SupabaseClient<Database>,
    rpc
  }
}

const sent = (n: number, tenant = T): Row[] =>
  Array.from({ length: n }, (_, i) => ({
    tenant_id: tenant,
    message_id: `M${i + 1}`,
    status: 'sent',
    channel: 'email',
    subject: `Subject ${i + 1}`,
    preview: null,
    campaign_name: 'May',
    name: null,
    angle_read_at: null,
    angle_tries: 0,
    picture_tries: 0
  }))
const variation = (template: string | null) => ({
  data: [
    {
      type: 'campaign-variation',
      id: 'V',
      attributes: {
        definition: { details: { channel: 'email', template_id: template } }
      }
    }
  ]
})
const template = (id: string) => ({
  data: {
    type: 'template',
    id,
    attributes: {
      editor_type: 'CODE',
      html: '<p>One pan does the work of five.</p>',
      text: null,
      updated: '2026-12-01T00:00:00Z'
    }
  }
})
const klaviyo = () => ({
  get: vi.fn(async (path: string) =>
    path.startsWith('/api/accounts')
      ? { data: [] }
      : path.startsWith('/api/templates/')
        ? template(path.slice('/api/templates/'.length).split('?')[0]!)
        : variation(`T${/M\d+/.exec(path)![0]}`)
  )
})
/**
 * Answers for every email it was given, with one angle. Asked which angles
 * are the same (that question has no emails), it says none.
 */
const reader = () =>
  vi.fn(async (_: unknown, input: { emails?: { ref: string }[] }) => ({
    ok: true,
    provider: 'gemini',
    model: 'm',
    content: {
      matches: [],
      newAngles: [
        {
          ref: 'N1',
          angle: 'One pan replaces five pots',
          restsOn: 'replaces',
          onlyFor: null
        }
      ],
      emails: (input.emails ?? []).map((e) => ({
        ref: e.ref,
        angle: 'N1',
        offer: null,
        holiday: null
      }))
    }
  }))
const deps = (
  client: { get: unknown } = klaviyo(),
  ask: unknown = reader(),
  over = {}
) => ({
  sourceFor: async () => ({
    kind: 'live' as const,
    client: client as KlaviyoClient,
    currency: 'USD'
  }),
  askFor: () => ask as Ask | null,
  now: () => start,
  deadline: start + 54_000,
  ...over
})

describe('reading the angles of past emails (ANGLE-001)', () => {
  it('reads each sent email’s words and tags every batch', async () => {
    const tables = { klaviyo_campaigns: sent(25) }
    const { db, rpc } = fakeDb(tables)
    const ask = reader()
    expect(await readTenantAngles(db, T, deps(klaviyo(), ask))).toEqual({
      state: 'read',
      emails: 25,
      left: false
    })
    expect(rpc).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(ask.mock.calls[0]![1])).toContain(
      'One pan does the work of five.'
    )
    expect(await readTenantAngles(db, T, deps())).toEqual({ state: 'nothing' })
  })

  it('compares with angles that are used or decided on only', async () => {
    const angle = (id: string, over: Row = {}) => ({
      tenant_id: T,
      id,
      words: `Reason ${id}`,
      kind: 'other',
      state: 'suggested',
      ad_source: null,
      ...over
    })
    const { db } = fakeDb({
      klaviyo_campaigns: [
        ...sent(1),
        { ...sent(2)[1]!, angle_read_at: 'before', angle_id: 'used' },
        // To be read again: it does not hold on to the angle it had.
        { ...sent(3)[2]!, angle_id: 'stale', angle_tries: 1 }
      ],
      brand_angles: [
        angle('used'),
        angle('unused'),
        angle('stale'),
        angle('ads', { ad_source: 'ads_manager' }),
        angle('approved', { state: 'approved' }),
        angle('refused', { state: 'rejected' })
      ]
    })
    const ask = reader()
    await readTenantAngles(db, T, deps(klaviyo(), ask))
    expect(ask.mock.calls[0]![1]).not.toHaveProperty('knownAngles')
    expect(ask.mock.calls[1]![1]).toMatchObject({
      knownAngles: ['used', 'ads', 'approved', 'refused'].map((id, i) => ({
        ref: `A${i + 1}`,
        angle: `Reason ${id}`
      }))
    })
  })

  it('compares a new email with those read before, and never waits for them', async () => {
    const before = () => ({
      klaviyo_campaigns: [
        ...sent(1),
        ...sent(6)
          .slice(1)
          .map((r) => ({ ...r, angle_read_at: 'before' }))
      ]
    })
    const own = (id: string) =>
      Array.from({ length: 12 }, (_, i) => `${id}x${i}`).join(' ')
    const ok = klaviyo()
    const client = (fails: (path: string) => boolean = () => false) => ({
      get: vi.fn(async (path: string) => {
        if (fails(path))
          throw new KlaviyoError('rate_limited', { endpoint: '/' })
        const read = await ok.get(path)
        const id = /templates\/(TM\d+)/.exec(path)?.[1]
        if (!id) return read
        const { data } = template(id)
        const html = `<p>${own(id)}</p>${data.attributes.html}`
        return { data: { ...data, attributes: { ...data.attributes, html } } }
      })
    })
    const ask = reader()
    expect(
      await readTenantAngles(fakeDb(before()).db, T, deps(client(), ask))
    ).toEqual({ state: 'read', emails: 1, left: false })
    expect(ask.mock.calls[0]![1].emails).toMatchObject([
      { says: own('TM1'), repeats: 'One pan does the work of five.' }
    ])
    // Klaviyo fails on the others: the new one is read as it is.
    const alone = reader()
    expect(
      await readTenantAngles(
        fakeDb(before()).db,
        T,
        deps(
          client((path) => !/M1(?:\D|$)/.test(path)),
          alone
        )
      )
    ).toEqual({ state: 'read', emails: 1, left: false })
    expect(alone.mock.calls[0]![1].emails).toMatchObject([{ repeats: '' }])
  })

  it('only ever reads Klaviyo', async () => {
    const { db } = fakeDb({ klaviyo_campaigns: sent(1) })
    const client = klaviyo()
    await readTenantAngles(db, T, deps(client))
    expect(Object.keys(client)).toEqual(['get'])
    for (const [path] of client.get.mock.calls)
      expect(path).toMatch(/^\/api\/(?:campaign-messages|templates)\//)
  })

  it('does nothing while the AI is fake or Klaviyo is off', async () => {
    const { db, rpc } = fakeDb({ klaviyo_campaigns: sent(1) })
    expect(await readTenantAngles(db, T, deps(klaviyo(), null))).toEqual({
      state: 'off',
      reason: 'ai_off'
    })
    expect(
      await readTenantAngles(
        db,
        T,
        deps(klaviyo(), reader(), {
          sourceFor: async () => ({ kind: 'off', reason: 'klaviyo_off' })
        })
      )
    ).toEqual({ state: 'off', reason: 'klaviyo_off' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('reads subjects only when the key cannot read templates', async () => {
    const { db } = fakeDb({ klaviyo_campaigns: sent(2) })
    const client = {
      get: vi.fn(async (path: string) => {
        if (path.startsWith('/api/templates/'))
          throw new KlaviyoError('missing_scope', { endpoint: '/x' })
        return variation('T1')
      })
    }
    expect(await readTenantAngles(db, T, deps(client))).toMatchObject({
      state: 'read',
      emails: 2
    })
  })

  it('waits an hour after a failure and lets go of its lease', async () => {
    const syncs: Row[] = []
    const { db, rpc } = fakeDb({
      klaviyo_campaigns: sent(1),
      klaviyo_campaign_syncs: syncs
    })
    const limited = {
      get: vi.fn(async () => {
        throw new KlaviyoError('rate_limited', { endpoint: '/x' })
      })
    }
    expect(await readTenantAngles(db, T, deps(limited))).toEqual({
      state: 'failed',
      reason: 'rate_limited'
    })
    expect(syncs[0]).toMatchObject({
      angles_reason: 'rate_limited',
      angles_lease_until: null
    })
    expect(await readTenantAngles(db, T, deps())).toEqual({ state: 'waiting' })
    const later = start + angleTiming.retryMs + 1
    expect(
      await readTenantAngles(
        db,
        T,
        deps(klaviyo(), reader(), {
          now: () => later,
          deadline: later + 54_000
        })
      )
    ).toMatchObject({ state: 'read', emails: 1 })
    expect(syncs[0]!.angles_reason).toBeNull()
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  /** Runs the hourly read until nothing is left; how many emails each call had. */
  const everyHour = async (
    tables: Record<string, Row[]>,
    client: unknown,
    ask: Ask
  ) => {
    const { db } = fakeDb(tables)
    const sizes: number[] = []
    const counted = (async (d: never, input: { emails: [] }, c: never) => {
      sizes.push(input.emails.length)
      return ask(d, input as never, c)
    }) as unknown as Ask
    for (let hour = 0; hour < 60; hour++) {
      const at = start + hour * 3_600_000
      const read = await readTenantAngles(
        db,
        T,
        deps(client as { get: unknown }, counted, {
          now: () => at,
          deadline: at + 54_000
        })
      )
      if (read.state === 'nothing') return { hours: hour, sizes }
    }
    return { hours: Infinity, sizes }
  }

  it.each([
    'invalid_output',
    'refused',
    'incomplete',
    'timeout',
    'rejected_request'
  ])(
    'gives up on one email the reader cannot answer for (%s), and reads all others',
    async (code) => {
      const tables = { klaviyo_campaigns: sent(25) }
      const good = reader()
      const ask = (async (d: never, input: { emails: { says: string }[] }) =>
        JSON.stringify(input).includes('Subject 3"')
          ? { ok: false, code }
          : good(d, input as never)) as unknown as Ask
      const run = await everyHour(tables, klaviyo(), ask)
      expect(run.hours).toBeLessThan(15)
      // Twenty, then the rest, then fives, then the bad one's group one by one.
      expect(run.sizes.length).toBeLessThan(15)
      expect(
        tables.klaviyo_campaigns.filter((r) => r.angle_read_at === 'given up')
      ).toMatchObject([{ message_id: 'M3' }])
    }
  )

  it('gives up on one email Klaviyo always fails on', async () => {
    const tables = { klaviyo_campaigns: sent(3) }
    const ok = klaviyo()
    const client = {
      get: async (path: string) => {
        if (path.includes('M2/') || path.includes('M2?'))
          throw new KlaviyoError('unavailable', { endpoint: '/x' })
        return ok.get(path)
      }
    }
    const { db } = fakeDb(tables)
    expect(await readTenantAngles(db, T, deps(client))).toMatchObject({
      emails: 2
    })
    expect(
      tables.klaviyo_campaigns.map((r) => [r.message_id, r.angle_tries])
    ).toEqual([
      ['M1', 0],
      ['M2', 1],
      ['M3', 0]
    ])
    // It waits its hour, fails again, and is then read by its subject alone.
    const ask = reader()
    expect((await everyHour(tables, client, ask as never)).hours).toBe(3)
    expect(tables.klaviyo_campaigns[1]!.angle_read_at).toBe('now')
    expect(ask.mock.calls[0]![1].emails).toMatchObject([
      { subject: 'Subject 2', says: '' }
    ])
  })

  it('reads an email that is alone, or next to another, and always fails', async () => {
    for (const [count, bad] of [
      [1, /M1\/|M1\?/],
      [2, /\/api\/templates\/T/],
      [6, /M[1-5]\/|M[1-5]\?/]
    ] as const) {
      const tables = { klaviyo_campaigns: sent(count) }
      const ok = klaviyo()
      const client = {
        get: async (path: string) => {
          if (bad.test(path))
            throw new KlaviyoError('unavailable', { endpoint: '/x' })
          return ok.get(path)
        }
      }
      const run = await everyHour(tables, client, reader() as never)
      expect(run.hours).toBeLessThan(12)
      expect(
        tables.klaviyo_campaigns.every((r) => r.angle_read_at === 'now')
      ).toBe(true)
    }
  })

  it('waits for the body of an email when Klaviyo failed on it once', async () => {
    const tables = { klaviyo_campaigns: sent(3) }
    const ok = klaviyo()
    let failures = 1
    const client = {
      get: async (path: string) => {
        if (path.includes('/templates/TM2') && failures-- > 0)
          throw new KlaviyoError('unavailable', { endpoint: '/x' })
        return ok.get(path)
      }
    }
    const ask = reader()
    await everyHour(tables, client, ask as never)
    const asked = ask.mock.calls.flatMap(([, input]) => input.emails)
    expect(asked).toHaveLength(3)
    expect(
      asked.every((e) => (e as { says?: string }).says?.includes('One pan'))
    ).toBe(true)
  })

  it('gives up on no email while Klaviyo is down, whatever failed before', async () => {
    const tables = {
      klaviyo_campaigns: sent(5).map((r) => ({ ...r, angle_tries: 1 }))
    }
    const down = {
      get: async () => {
        throw new KlaviyoError('unavailable', { endpoint: '/x' })
      }
    }
    await everyHour(tables, down, reader() as never)
    expect(tables.klaviyo_campaigns.map((r) => r.angle_tries)).toEqual([
      1, 1, 1, 1, 1
    ])
  })

  it('blames no email for an outage or a spent budget', async () => {
    for (const code of [
      'cap_reached',
      'ledger_unavailable',
      'provider_account',
      'rate_limited',
      'setup_required',
      'unavailable'
    ]) {
      const tables = { klaviyo_campaigns: sent(2) }
      const { db } = fakeDb(tables)
      const ask = async () => ({ ok: false, code })
      expect(await readTenantAngles(db, T, deps(klaviyo(), ask))).toEqual({
        state: 'failed',
        reason: code
      })
      expect(tables.klaviyo_campaigns.map((r) => r.angle_tries)).toEqual([0, 0])
    }
    const tables = { klaviyo_campaigns: sent(2) }
    const { db } = fakeDb(tables)
    const down = {
      get: async () => {
        throw new KlaviyoError('unavailable', { endpoint: '/x' })
      }
    }
    expect(await readTenantAngles(db, T, deps(down))).toMatchObject({
      reason: 'unavailable'
    })
    expect(tables.klaviyo_campaigns.map((r) => r.angle_tries)).toEqual([0, 0])
  })

  it('never reads one workspace twice at once', async () => {
    const { db, rpc } = fakeDb({
      klaviyo_campaigns: sent(1),
      klaviyo_campaign_syncs: [
        {
          tenant_id: T,
          angles_lease_until: new Date(start + 60_000).toISOString()
        }
      ]
    })
    expect(await readTenantAngles(db, T, deps())).toEqual({ state: 'busy' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('goes on to the next workspace when one fails', async () => {
    const { db } = fakeDb({
      klaviyo_campaigns: [...sent(1), ...sent(1, T2)],
      workspace_connections: [T, T2].map((tenant_id) => ({
        tenant_id,
        provider: 'klaviyo',
        status: 'connected',
        mode: 'live'
      }))
    })
    const good = deps()
    expect(
      await runAngleReads(db, {
        ...good,
        sourceFor: async (t) => {
          if (t === T) throw new Error('x')
          return good.sourceFor()
        }
      })
    ).toEqual({ state: 'done', connected: 2, read: 1, emails: 1, failed: 1 })
  })
})

describe('the words on the pictures of past emails (ANGLE-009)', () => {
  const pictures = vi.mocked(readPictureWords)
  const look = { lookFor: () => ({ ask: reader(), fetcher: {} }) }
  const hour = 3_600_000
  /** Its words, whether they were read, failed picture and angle reads. */
  const seen = (tables: { klaviyo_campaigns: Row[] }) =>
    tables.klaviyo_campaigns.map((r) => [
      r.picture_words ?? null,
      Boolean(r.pictures_read_at),
      r.picture_tries,
      r.angle_tries
    ])
  const readAll = (
    db: SupabaseClient<Database>,
    ask = reader(),
    over = {},
    client: { get: unknown } = klaviyo()
  ) => readTenantAngles(db, T, deps(client, ask, { ...look, ...over }))
  const said = (ask: ReturnType<typeof reader>, call = 0) =>
    ask.mock.calls[call]![1].emails as unknown as {
      says: string
      repeats: string
    }[]

  it('reads each email’s pictures once and gives their words to the reader', async () => {
    pictures.mockReset().mockResolvedValue({ words: 'It lasts for years.' })
    const tables = { klaviyo_campaigns: sent(7) }
    const { db } = fakeDb(tables)
    const ask = reader()
    const client = klaviyo()
    const open = { deadline: start + 240_000 }
    expect(await readAll(db, ask, open, client)).toEqual({
      state: 'read',
      emails: 7,
      left: false
    })
    expect(pictures).toHaveBeenCalledTimes(7)
    expect(pictures.mock.calls[0]![0]).toContain('One pan does the work')
    expect(said(ask)).toHaveLength(7)
    for (const e of said(ask))
      expect(`${e.says} ${e.repeats}`).toMatch(
        /It lasts for years\.\s+One pan does the work of five\./
      )
    // Two answers of Klaviyo for each email, not four.
    expect(client.get).toHaveBeenCalledTimes(14)
    // Read again: the pictures are not opened or paid for a second time.
    for (const row of tables.klaviyo_campaigns) row.angle_read_at = null
    expect(await readAll(db)).toMatchObject({ emails: 7 })
    expect(pictures).toHaveBeenCalledTimes(7)
  })

  it('gives a long text and long pictures each their own share', async () => {
    const many = (word: string) =>
      Array.from({ length: 700 }, (_, i) => `${word}${i}`).join(' ')
    pictures.mockReset().mockResolvedValue({ words: many('pic') })
    const { db } = fakeDb({ klaviyo_campaigns: sent(1) })
    const ok = klaviyo()
    const client = {
      get: async (path: string) => {
        const read = await ok.get(path)
        if (!path.startsWith('/api/templates/')) return read
        const { data } = template('TM1')
        const attributes = {
          ...data.attributes,
          html: `<p>${many('text')}</p>`
        }
        return { data: { ...data, attributes } }
      }
    }
    const ask = reader()
    await readAll(db, ask, {}, client)
    const { says } = said(ask)[0]!
    expect(says.match(/pic\d+/g)!.length).toBeGreaterThan(150)
    expect(says.match(/text\d+/g)!.length).toBeGreaterThan(150)
  })

  it('reads the text alone while no AI that sees is set up', async () => {
    pictures.mockReset()
    const tables = { klaviyo_campaigns: sent(1) }
    const { db } = fakeDb(tables)
    expect(await readAll(db, reader(), { lookFor: () => null })).toMatchObject({
      emails: 1
    })
    expect(pictures).not.toHaveBeenCalled()
    expect(seen(tables)).toEqual([[null, false, 0, 0]])
  })

  it('reads an email from its text once its pictures failed three times', async () => {
    pictures.mockReset().mockResolvedValue({ failed: 'pictures_not_opened' })
    const tables = { klaviyo_campaigns: sent(1) }
    const { db } = fakeDb(tables)
    const states = []
    for (let run = 0; run < 3; run++) {
      const at = start + run * hour
      const over = { now: () => at, deadline: at + 54_000 }
      states.push((await readAll(db, reader(), over)).state)
      // Within the hour it is not tried or paid for again.
      if (run < 2)
        expect(await readAll(db, reader(), over)).toEqual({ state: 'waiting' })
    }
    expect(states).toEqual(['failed', 'failed', 'read'])
    // Only the third try goes on without a picture that is late.
    expect(pictures.mock.calls.map((call) => call[4])).toEqual([
      false,
      false,
      true
    ])
    expect(seen(tables)).toEqual([[null, false, 3, 0]])
    expect(tables.klaviyo_campaigns[0]!.angle_read_at).toBe('now')
  })

  it('keeps what it paid for and blames no email when the budget is spent', async () => {
    pictures
      .mockReset()
      .mockResolvedValueOnce({ words: 'Made by hand.' })
      .mockResolvedValue({ failed: 'cap_reached' })
    const tables = { klaviyo_campaigns: sent(3) }
    const { db } = fakeDb(tables)
    const ask = reader()
    expect(await readAll(db, ask)).toEqual({
      state: 'failed',
      reason: 'cap_reached'
    })
    expect(ask).not.toHaveBeenCalled()
    expect(seen(tables)).toEqual([
      ['Made by hand.', true, 0, 0],
      [null, false, 0, 0],
      [null, false, 0, 0]
    ])
  })

  it('stops after one group when nothing can be read, and still finds the other angles', async () => {
    pictures.mockReset().mockResolvedValue({ failed: 'provider_account' })
    const tables = {
      klaviyo_campaigns: sent(15).map((r, i) =>
        i < 12 ? r : { ...r, pictures_read_at: 'before', picture_words: 'Old.' }
      )
    }
    const { db } = fakeDb(tables)
    expect(
      await readAll(db, reader(), { deadline: start + 240_000 })
    ).toMatchObject({ state: 'read', emails: 3 })
    expect(pictures).toHaveBeenCalledTimes(5)
    expect(seen(tables).filter(([, , tries]) => tries === 1)).toHaveLength(5)
    // However long it lasts, every email gets an answer in the end.
    let run = 1
    for (; run < 30; run++) {
      const at = start + run * hour
      const read = await readAll(db, reader(), {
        now: () => at,
        deadline: at + 54_000
      })
      if (read.state === 'nothing') break
    }
    expect(run).toBeLessThan(15)
  })

  it('never lets one email Klaviyo hangs on hold up the others', async () => {
    pictures.mockReset().mockResolvedValue({ words: null })
    const tables = { klaviyo_campaigns: sent(4) }
    const { db } = fakeDb(tables)
    const ok = klaviyo()
    let at = start
    const client = {
      get: async (path: string) => {
        if (/M2(?:\D|$)/.test(path)) {
          at += 6_000
          throw new KlaviyoError('unavailable', { endpoint: '/x' })
        }
        return ok.get(path)
      }
    }
    let run = 0
    for (; run < 30; run++) {
      at = start + run * hour
      const read = await readAll(
        db,
        reader(),
        { now: () => at, deadline: at + 54_000 },
        client
      )
      if (run === 3)
        expect(tables.klaviyo_campaigns.map((r) => r.angle_read_at)).toEqual([
          'now',
          null,
          'now',
          'now'
        ])
      if (read.state === 'nothing') break
    }
    expect(run).toBeLessThan(12)
    expect(tables.klaviyo_campaigns[1]!.angle_read_at).toBe('now')
  })

  it('reads the ready emails first when there is no time for both', async () => {
    pictures.mockReset().mockResolvedValue({ words: null })
    const tables = {
      klaviyo_campaigns: [
        ...sent(1),
        ...sent(4)
          .slice(1)
          .map((r) => ({ ...r, pictures_read_at: 'before' }))
      ]
    }
    const { db } = fakeDb(tables)
    let at = start
    const slow = vi.fn(async (d: unknown, input: { emails?: [] }) => {
      at += 10_000
      return reader()(d, input as never)
    })
    // An hourly run with a new email: the three that wait get their angle.
    expect(await readAll(db, slow as never, { now: () => at })).toMatchObject({
      state: 'read',
      emails: 3
    })
    expect(pictures).not.toHaveBeenCalled()
  })

  it('counts nothing while Klaviyo is down', async () => {
    pictures.mockReset()
    const tables = { klaviyo_campaigns: sent(3) }
    const { db } = fakeDb(tables)
    const down = {
      get: async () => {
        throw new KlaviyoError('unavailable', { endpoint: '/x' })
      }
    }
    expect(await readAll(db, reader(), {}, down)).toMatchObject({
      state: 'failed'
    })
    expect(seen(tables)).toEqual([0, 1, 2].map(() => [null, false, 0, 0]))
  })

  it('does not call pictures read when the key cannot open the email', async () => {
    pictures.mockReset()
    const tables = { klaviyo_campaigns: sent(2) }
    const { db } = fakeDb(tables)
    const client = {
      get: async (path: string) => {
        if (path.startsWith('/api/templates/'))
          throw new KlaviyoError('missing_scope', { endpoint: '/x' })
        return variation('T1')
      }
    }
    expect(await readAll(db, reader(), {}, client)).toMatchObject({ emails: 2 })
    expect(pictures).not.toHaveBeenCalled()
    expect(seen(tables)).toEqual([0, 1].map(() => [null, false, 3, 0]))
  })

  it('starts no pictures and no angles that cannot end in time', async () => {
    let at = start
    pictures.mockReset().mockImplementation(async () => {
      at += 4_000
      return { words: null }
    })
    const tables = { klaviyo_campaigns: sent(12) }
    const { db } = fakeDb(tables)
    const ask = reader()
    expect(await readAll(db, ask, { now: () => at })).toEqual({
      state: 'read',
      emails: 0,
      left: true
    })
    // The second five would end after the run does.
    expect(seen(tables).filter(([, done]) => done)).toHaveLength(5)
    expect(ask).not.toHaveBeenCalled()
    // With the time the Angles page has, all is done in one go.
    at = start
    expect(
      await readAll(db, ask, { now: () => at, deadline: start + 240_000 })
    ).toEqual({ state: 'read', emails: 12, left: false })
  })
})
