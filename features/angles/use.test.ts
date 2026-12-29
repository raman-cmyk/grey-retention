import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import type { PlannedSlot } from '@/features/strategy/plan'
import {
  angleForEmail,
  anglesForChat,
  anglesForEmails,
  anglesForPlan,
  hasApprovedAngle,
  type EmailUse
} from './use'

type Row = Record<string, unknown>
const t = 'bea58105-bfa1-43f1-ab2c-959d9d9ceed0'
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const day = (n: number) =>
  new Date(Date.parse('2027-01-01T10:00:00Z') + n * 86_400_000).toISOString()
const angle = (n: number, words: string, over: Row = {}): Row => ({
  id: id(n),
  words,
  kind: 'other',
  niche: null,
  state: 'approved',
  revision: 2,
  found_key: words.toLowerCase(),
  found_in: 'ads',
  ad_source: 'ads_manager',
  ad_count: 5,
  ad_spend: 1000,
  ad_purchases: 40,
  ad_purchase_value: 5000 - n * 500,
  ad_roas: 5 - n / 2,
  ad_currency: 'USD',
  decided_at: day(-9),
  created_at: day(-10),
  ...over
})
const three = [
  angle(1, 'One pan replaces five pots', { kind: 'replaces' }),
  angle(2, 'Made from one block of steel', { kind: 'ingredients' }),
  angle(3, 'Lasts a whole lifetime')
]

let tables: Record<string, Row[]>
let broken: string | null
let conflicts: number
const reads: string[] = []
/** A small PostgREST: the filters the step uses, on the rows above. */
const db = {
  from(table: string) {
    reads.push(table)
    let rows = [...(tables[table] ?? [])]
    const answer = () =>
      broken === table
        ? { data: null, error: { code: '57014' } }
        : { data: rows, error: null }
    const query = {
      select: () => query,
      eq: (k: string, v: unknown) => {
        rows = rows.filter((r) => !(k in r) || r[k] === v)
        return query
      },
      neq: (k: string, v: unknown) => {
        rows = rows.filter((r) => r[k] !== v)
        return query
      },
      not: (k: string) => {
        rows = rows.filter((r) => r[k] !== null)
        return query
      },
      order: (k: string, o?: { ascending?: boolean }) => {
        rows.sort(
          (a, b) =>
            String(a[k]).localeCompare(String(b[k]), 'en', { numeric: true }) *
            (o?.ascending === false ? -1 : 1)
        )
        return query
      },
      limit: (n: number) => {
        rows = rows.slice(0, n)
        return query
      },
      range: (a: number, b: number) => {
        rows = rows.slice(a, b + 1)
        return query
      },
      in: (k: string, v: unknown[]) => {
        rows = rows.filter((r) => v.includes(r[k]))
        return query
      },
      maybeSingle: async () => {
        const { data, error } = answer()
        return { data: data?.[0] ?? null, error }
      },
      then: (ok: (r: unknown) => unknown, no: (e: unknown) => unknown) =>
        Promise.resolve(answer()).then(ok, no)
    }
    return query
  },
  rpc: vi.fn(async (_name: string, a: Row) => {
    const uses = tables.brand_angle_uses!
    const latest = Math.max(0, ...uses.map((u) => Number(u.seq)))
    if (conflicts > 0) {
      conflicts--
      return { data: null, error: { code: 'PT409' } }
    }
    if (a.expected !== latest) return { data: null, error: { code: 'PT409' } }
    if (a.p_send_at === undefined)
      return { data: null, error: { code: '22023' } }
    tables.brand_angle_uses = [
      ...uses.filter((u) => u.use_key !== a.p_key),
      {
        use_key: a.p_key,
        angle_id: a.p_angle,
        send_at: a.p_send_at,
        seq: latest + 1
      }
    ]
    return { data: latest + 1, error: null }
  })
} as unknown as Parameters<typeof angleForEmail>[0]

const emailUse = (n: number, over: Partial<EmailUse> = {}): EmailUse => ({
  tenantId: t,
  key: `design:${n}`,
  sendAt: day(n),
  audience: 'Engaged 90 days',
  product: 'Iron Pan',
  catalog: ['Iron Pan', 'Steel Kettle'],
  ...over
})
const saved = (key: string) =>
  tables.brand_angle_uses!.find((u) => u.use_key === key)

beforeEach(() => {
  broken = null
  conflicts = 0
  reads.length = 0
  vi.mocked(db.rpc).mockClear()
  tables = {
    brand_angles: three,
    brand_angle_uses: [],
    klaviyo_campaigns: [],
    strategy_runs: [],
    workspace_connections: [],
    tenants: [{ timezone: 'UTC' }]
  }
})

describe('an approved angle for one email (ANGLE-002)', () => {
  it('changes nothing for a brand without an approved angle', async () => {
    tables.brand_angles = three.map((a) => ({ ...a, state: 'suggested' }))
    expect(await angleForEmail(db, emailUse(1))).toBeNull()
    expect(await anglesForChat(db, t)).toBeNull()
    expect(await hasApprovedAngle(db, t)).toBe(false)
    expect(new Set(reads)).toEqual(new Set(['brand_angles']))
    expect(db.rpc).not.toHaveBeenCalled()
  })

  it('gives each next email another angle and remembers it', async () => {
    const picked: (string | undefined)[] = []
    for (let n = 1; n <= 10; n++)
      picked.push((await angleForEmail(db, emailUse(n)))?.approved.words)
    expect(picked).not.toContain(undefined)
    picked.forEach((w, i) => expect(w).not.toBe(picked[i + 1]))
    const count = (w: unknown) => picked.filter((p) => p === w).length
    expect([
      count(three[0]!.words),
      count(three[1]!.words),
      count(three[2]!.words)
    ]).toEqual([5, 3, 2])
    expect(tables.brand_angle_uses).toHaveLength(10)
  })

  it('keeps the angle of an email that is claimed again', async () => {
    const first = await angleForEmail(db, emailUse(1))
    await angleForEmail(db, emailUse(2))
    expect(await angleForEmail(db, emailUse(1))).toEqual(first)
    expect(tables.brand_angle_uses).toHaveLength(2)
  })

  it('looks at the emails already sent and at the 15-day plan', async () => {
    tables.klaviyo_campaigns = [
      {
        status: 'sent',
        send_at: day(0),
        angle_read_at: day(0),
        angle_id: id(1),
        angle_offer: null,
        results: null
      }
    ]
    tables.strategy_runs = [
      {
        state: 'planned',
        created_at: day(0),
        'pulse->>summary': 'A normal plan',
        plan: {
          slots: [
            { date: '2027-01-03', time: '10:00', approvedAngle: { id: id(2) } }
          ]
        }
      },
      {
        state: 'planned',
        created_at: day(1),
        'pulse->>summary': 'Owner-confirmed campaign setup',
        plan: {
          slots: [
            { date: '2027-01-03', time: '10:00', approvedAngle: { id: id(3) } }
          ]
        }
      }
    ]
    expect((await angleForEmail(db, emailUse(1)))?.approved.id).toBe(id(3))
  })

  it('leaves the owner’s own idea, and knows when it is an approved angle', async () => {
    expect(
      await angleForEmail(
        db,
        emailUse(1, { ownerWords: 'Tell our founder story' })
      )
    ).toBeNull()
    expect(saved('design:1')).toMatchObject({ angle_id: null })
    expect(
      await angleForEmail(
        db,
        emailUse(2, { ownerWords: 'Say it lasts a whole lifetime, please' })
      )
    ).toMatchObject({
      words: 'Say it lasts a whole lifetime, please',
      approved: { id: id(3) }
    })
  })

  it('follows an email the owner moved to another day', async () => {
    const first = await angleForEmail(db, emailUse(5))
    const second = await angleForEmail(db, emailUse(7))
    expect(second?.approved.id).not.toBe(first?.approved.id)
    tables.client_design_jobs = [{ id: '5', campaign_id: 'c5' }]
    tables.reference_campaigns = [{ id: 'c5', send_at: day(8) }]
    expect((await angleForEmail(db, emailUse(9)))?.approved.id).not.toBe(
      first?.approved.id
    )
  })

  it('forgets an email the owner deleted, and a setup never sent off', async () => {
    tables.brand_angles = three.slice(0, 2)
    await angleForEmail(db, emailUse(1))
    await angleForEmail(db, emailUse(2, { sendAt: day(1) }))
    // Both angles are on that day already.
    expect(await angleForEmail(db, emailUse(3, { sendAt: day(1) }))).toBeNull()
    tables.client_design_jobs = [{ id: '1', campaign_id: 'c1' }]
    tables.reference_campaigns = [{ id: 'c1', send_at: day(1) }]
    // Klaviyo did not confirm it: that email may still be sent.
    tables.campaign_list_removals = [{ card_id: 'c1', state: 'blocked' }]
    expect(await angleForEmail(db, emailUse(3, { sendAt: day(1) }))).toBeNull()
    tables.campaign_list_removals = [{ card_id: 'c1', state: 'removed' }]
    expect(
      (await angleForEmail(db, emailUse(3, { sendAt: day(1) })))?.approved.id
    ).toBe(id(1))

    tables.brand_angle_uses = []
    tables.brand_angles = three.slice(0, 1)
    await angleForEmail(db, emailUse(1, { key: 'setup:s1:0' }))
    expect(saved('setup:s1:0')).toMatchObject({ angle_id: id(1) })
    tables.campaign_setups = [{ id: 's1', state: 'draft', result: null }]
    expect(await angleForEmail(db, emailUse(2))).not.toBeNull()
    tables.brand_angle_uses = [saved('setup:s1:0')!]
    tables.campaign_setups = [
      {
        id: 's1',
        state: 'submitted',
        result: {
          jobs: [
            {
              index: 0,
              kind: 'email',
              id: '11111111-1111-4111-8111-111111111111'
            }
          ],
          plannedSms: 0
        }
      }
    ]
    expect(await angleForEmail(db, emailUse(2))).toBeNull()
    // The owner moved it a week, with another email in between.
    tables.build_delivery_jobs = [
      { build_id: '11111111-1111-4111-8111-111111111111', send_at: day(8) }
    ]
    tables.klaviyo_campaigns = [
      { status: 'sent', send_at: day(5), angle_read_at: day(5), angle_id: null }
    ]
    expect(await angleForEmail(db, emailUse(2))).not.toBeNull()
  })

  it('gives emails without a date a different angle one after another', async () => {
    const picked: (string | undefined)[] = []
    for (let n = 1; n <= 4; n++)
      picked.push(
        (await angleForEmail(db, emailUse(n, { sendAt: null })))?.approved.id
      )
    expect(picked).not.toContain(undefined)
    picked.forEach((p, i) => expect(p).not.toBe(picked[i + 1]))
    expect(saved('design:1')).toMatchObject({ send_at: null })
  })

  it('reads once for a whole sequence, and stops at the first failure', async () => {
    const sequence = [1, 3, 5, 7].map((n) =>
      emailUse(n, { key: `setup:s1:${n}`, format: 'designed' })
    )
    tables.campaign_setups = [{ id: 's1', state: 'draft', result: null }]
    const made = await anglesForEmails(db, sequence)
    expect(made).not.toContain(null)
    made.forEach((m, i) =>
      expect(m?.approved.id).not.toBe(made[i + 1]?.approved.id)
    )
    expect(reads.filter((r) => r === 'brand_angle_uses')).toHaveLength(1)
    // Decided meanwhile: read again, its own emails still count.
    conflicts = 1
    const again = await anglesForEmails(db, sequence)
    expect(again.map((m) => m?.approved.id)).toEqual(
      made.map((m) => m?.approved.id)
    )

    reads.length = 0
    broken = 'brand_angle_uses'
    expect(await anglesForEmails(db, sequence)).toEqual([
      null,
      null,
      null,
      null
    ])
    expect(reads.filter((r) => r === 'brand_angle_uses')).toHaveLength(1)
  })

  it('waits six seconds at most for the whole sequence', async () => {
    vi.useFakeTimers()
    try {
      const late = vi.mocked(db.rpc).getMockImplementation()!
      vi.mocked(db.rpc)
        .mockImplementationOnce(late)
        .mockImplementationOnce(() => new Promise(() => {}) as never)
      const calls = vi.mocked(db.rpc).mock.calls.length
      const made = anglesForEmails(db, [emailUse(1), emailUse(3), emailUse(5)])
      await vi.advanceTimersByTimeAsync(6_000)
      const [first, ...rest] = await made
      expect(first).not.toBeNull()
      expect(rest).toEqual([null, null])
      expect(vi.mocked(db.rpc).mock.calls.length - calls).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves a campaign planned before the approval as it was', async () => {
    expect(
      await angleForEmail(db, emailUse(1, { plannedAt: day(-20) }))
    ).toBeNull()
    expect(db.rpc).not.toHaveBeenCalled()
    expect(
      await angleForEmail(db, emailUse(1, { plannedAt: day(-1) }))
    ).not.toBeNull()
  })

  it('gives a text email no angle that needs a design', async () => {
    expect(
      (await angleForEmail(db, emailUse(1, { format: 'text' })))?.approved.id
    ).toBe(id(3))
  })

  it('chooses again when another email was decided meanwhile', async () => {
    conflicts = 2
    expect(await angleForEmail(db, emailUse(1))).not.toBeNull()
    expect(db.rpc).toHaveBeenCalledTimes(3)
    conflicts = 3
    expect(await angleForEmail(db, emailUse(2))).toBeNull()
  })

  it('never holds an email when something cannot be read or saved', async () => {
    for (const table of Object.keys(tables)) {
      broken = table
      await expect(angleForEmail(db, emailUse(1))).resolves.toSatisfy(
        (r) => r === null || typeof r === 'object'
      )
      if (table === 'brand_angles')
        expect(await hasApprovedAngle(db, t)).toBeNull()
    }
    broken = null
    vi.mocked(db.rpc).mockRejectedValueOnce(new Error('offline'))
    expect(await angleForEmail(db, emailUse(1))).toBeNull()
  })
})

describe('approved angles on the 15-day plan (ANGLE-002)', () => {
  const slot = (n: number, over: Partial<PlannedSlot> = {}): PlannedSlot =>
    ({
      date: day(n).slice(0, 10),
      time: '10:00',
      emailType: 'bestseller',
      angle: `Planned idea ${n}`,
      products: [{ id: 'p', title: 'Iron Pan' }],
      offer: null,
      audience: { id: 'a', label: 'Engaged 90 days' },
      why: 'why',
      evidence: [],
      ...over
    }) as PlannedSlot
  const plan = {
    tenantId: t,
    timezone: 'UTC',
    catalog: ['Iron Pan'],
    noTextEmails: false
  }

  it('leaves the plan as it is without approved angles or when it fails', async () => {
    const slots = [slot(1), slot(3)]
    tables.brand_angles = []
    expect(await anglesForPlan(db, plan, slots)).toBe(slots)
    tables.brand_angles = three
    broken = 'brand_angle_uses'
    expect(await anglesForPlan(db, plan, slots)).toBe(slots)
  })

  it('goes by date, never the same twice in a row, and changes only the angle', async () => {
    const slots = [slot(7), slot(1), slot(3), slot(5)]
    const made = await anglesForPlan(db, plan, slots)
    const byDate = [...made].sort((a, b) => a.date.localeCompare(b.date))
    byDate.forEach((s, i) => {
      expect(s.approvedAngle?.words).toBe(s.angle)
      expect(s.approvedAngle?.id).not.toBe(byDate[i + 1]?.approvedAngle?.id)
    })
    expect(
      made.map((s, i) => ({
        ...s,
        angle: slots[i]!.angle,
        approvedAngle: undefined
      }))
    ).toEqual(slots.map((s) => ({ ...s, approvedAngle: undefined })))
    expect(db.rpc).not.toHaveBeenCalled()
  })

  it('knows the last email of the plan before, not what it replaces', async () => {
    tables.strategy_runs = [
      {
        state: 'planned',
        created_at: day(0),
        'pulse->>summary': 'A normal plan',
        plan: {
          slots: [
            { date: '2027-01-01', time: '10:00', approvedAngle: { id: id(1) } },
            { date: '2027-01-02', time: '10:00', approvedAngle: { id: id(2) } }
          ]
        }
      }
    ]
    const [first] = await anglesForPlan(db, plan, [slot(1)])
    expect(first?.approvedAngle?.id).not.toBe(id(1))
    expect(first?.approvedAngle).toBeDefined()
  })

  it('goes by the store’s own day where the plan before ends', async () => {
    tables.tenants = [{ timezone: 'America/Los_Angeles' }]
    tables.strategy_runs = [
      {
        state: 'planned',
        created_at: day(0),
        'pulse->>summary': 'A normal plan',
        plan: {
          slots: [
            // 18:00 in Los Angeles is the next day in UTC.
            { date: '2027-01-01', time: '18:00', approvedAngle: { id: id(1) } }
          ]
        }
      }
    ]
    const [first] = await anglesForPlan(
      db,
      { ...plan, timezone: 'America/Los_Angeles' },
      [slot(1)]
    )
    expect(first?.approvedAngle?.id).toBe(id(2))
  })

  it('writes a founder’s reason as a plain letter, one email in three at most', async () => {
    tables.brand_angles = [
      angle(4, 'I make every pan by hand', { kind: 'founder' })
    ]
    const slots = [1, 3, 5, 7, 9, 11].map((n) => slot(n))
    const made = await anglesForPlan(db, plan, slots)
    const letters = made.filter((s) => s.approvedAngle)
    expect(letters).toHaveLength(2)
    expect(letters.every((s) => s.format === 'text')).toBe(true)
    expect(
      (await anglesForPlan(db, { ...plan, noTextEmails: true }, slots)).some(
        (s) => s.approvedAngle
      )
    ).toBe(false)
  })
})

describe('approved angles in the chat (ANGLE-002)', () => {
  it('lists them with the order to use them in', async () => {
    tables.brand_angles = [
      ...three,
      angle(5, 'Light enough for small hands', { niche: 'Kids' })
    ]
    const chat = await anglesForChat(db, t)
    expect(chat?.angles.map((a) => [a.ref, a.design, a.only_for])).toEqual([
      ['A1', 'comparison', null],
      ['A2', 'breakdown', null],
      ['A3', null, null],
      ['A4', null, 'Kids']
    ])
    expect(chat?.next_in_order).toHaveLength(16)
    expect(chat?.next_in_order).not.toContain('A4')
    chat!.next_in_order.forEach((ref, i, all) =>
      expect(ref).not.toBe(all[i + 1])
    )
  })
})
