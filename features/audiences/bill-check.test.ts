import { describe, expect, it, vi } from 'vitest'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import {
  billingUsagePath,
  savingsSegmentBody,
  savingsSegmentLookup,
  savingsSegmentName,
  segmentCheckPath
} from '@/lib/providers/klaviyo/savings'
import { projectedSends, readBillCheck } from './bill-check'

vi.mock('server-only', () => ({}))

const now = Date.parse('2026-12-11T00:00:00Z')
const metrics = {
  receivedEmail: 'RcvEml',
  openedEmail: 'OpnEml',
  clickedEmail: 'ClkEml',
  placedOrders: ['PlcdOr', 'ApiOrd'],
  complete: true
}
const meter = (id: string, used: number, max: number) => ({
  type: 'billing-usage',
  id,
  attributes: {
    usage_used: used,
    usage_max: max,
    unit: 'x',
    period_start: '2026-12-01T00:00:00+00:00',
    period_end: '2026-12-31T00:00:00+00:00'
  }
})
const usage = {
  data: [
    meter('active_profiles', 8240, 10_000),
    meter('email_sends', 10_000, 100_000)
  ]
}
const definition = savingsSegmentBody({
  receivedEmail: 'RcvEml',
  openedEmail: 'OpnEml',
  clickedEmail: 'ClkEml',
  placedOrders: ['PlcdOr']
}).data.attributes.definition
const segment = (over: Record<string, unknown> = {}) => ({
  type: 'segment',
  id: 'Seg123',
  attributes: {
    name: savingsSegmentName,
    definition,
    is_processing: false,
    profile_count: 3120,
    ...over
  }
})
const listed = {
  data: [
    { type: 'segment', id: 'Seg123', attributes: { name: savingsSegmentName } }
  ]
}

function client(answers: Record<string, unknown>, create?: unknown) {
  const calls: string[] = []
  const c: KlaviyoClient = {
    get: async (path) => {
      calls.push(path)
      const answer = answers[path]
      if (answer instanceof Error) throw answer
      if (answer === undefined) throw new Error(`unexpected ${path}`)
      return answer
    },
    next: async () => {
      throw new Error('no paging')
    },
    write: async () => {
      throw new Error('no generic writes')
    },
    query: async () => {
      throw new Error('no queries')
    },
    createSavingsSegment: vi.fn(async () => {
      calls.push('create')
      if (create instanceof Error) throw create
      return create
    })
  }
  return { c, calls }
}
const read = (c: KlaviyoClient, m = metrics, currency: string | null = 'USD') =>
  readBillCheck(c, m, currency, now, () => true)

describe('Klaviyo bill check (AUD-HOME-002)', () => {
  it('reads the plan, finds the GROS segment by name and its size by id', async () => {
    const { c, calls } = client({
      [billingUsagePath]: usage,
      [savingsSegmentLookup]: listed,
      [segmentCheckPath('Seg123')]: { data: segment() }
    })
    expect(await read(c)).toEqual({
      checkedAt: new Date(now).toISOString(),
      active: 8240,
      planProfiles: 10_000,
      monthlySends: 30_000,
      priceable: true,
      segment: { id: 'Seg123', people: 3120 },
      problem: null
    })
    expect(calls).toEqual([
      billingUsagePath,
      savingsSegmentLookup,
      segmentCheckPath('Seg123')
    ])
    // Klaviyo's list of segments cannot give a size.
    expect(savingsSegmentLookup).not.toContain('additional-fields')
  })

  it('does not price another currency or an Email + SMS plan', async () => {
    const answers = {
      [savingsSegmentLookup]: listed,
      [segmentCheckPath('Seg123')]: { data: segment() }
    }
    const cad = client({ ...answers, [billingUsagePath]: usage })
    expect((await read(cad.c, metrics, 'CAD')).priceable).toBe(false)
    const sms = client({
      ...answers,
      [billingUsagePath]: {
        data: [...usage.data, meter('sms_credits', 10, 1250)]
      }
    })
    expect((await read(sms.c)).priceable).toBe(false)
  })

  it('creates the segment once when missing, excluding every order source', async () => {
    const { c, calls } = client(
      { [billingUsagePath]: usage, [savingsSegmentLookup]: { data: [] } },
      { data: segment({ is_processing: true, profile_count: undefined }) }
    )
    const check = await read(c)
    expect(check.segment).toEqual({ id: 'Seg123', people: null })
    expect(check.problem).toBeNull()
    expect(calls).toEqual([billingUsagePath, savingsSegmentLookup, 'create'])
    expect(c.createSavingsSegment).toHaveBeenCalledWith({
      receivedEmail: 'RcvEml',
      openedEmail: 'OpnEml',
      clickedEmail: 'ClkEml',
      placedOrders: ['PlcdOr', 'ApiOrd']
    })
  })

  it('never creates the segment from an incomplete metrics read', async () => {
    const { c, calls } = client({
      [billingUsagePath]: usage,
      [savingsSegmentLookup]: { data: [] }
    })
    expect(await read(c, { ...metrics, complete: false })).toMatchObject({
      segment: null,
      problem: 'failed'
    })
    expect(calls).not.toContain('create')
  })

  it('stops trusting a GROS segment whose rules someone changed', async () => {
    const everyone = { condition_groups: [definition.condition_groups[0]] }
    const { c } = client({
      [billingUsagePath]: usage,
      [savingsSegmentLookup]: listed,
      [segmentCheckPath('Seg123')]: { data: segment({ definition: everyone }) }
    })
    expect(await read(c)).toMatchObject({
      segment: null,
      problem: 'segment_changed'
    })
  })

  it('names what is missing and keeps the rest', async () => {
    const noUsage = client({
      [billingUsagePath]: new KlaviyoError('missing_scope', {
        endpoint: '/api/billing-usage',
        scope: 'usage:read'
      }),
      [savingsSegmentLookup]: listed,
      [segmentCheckPath('Seg123')]: { data: segment() }
    })
    expect(await read(noUsage.c)).toMatchObject({
      active: null,
      priceable: false,
      segment: { id: 'Seg123', people: 3120 },
      problem: 'no_usage_access'
    })

    const locked = client(
      { [billingUsagePath]: usage, [savingsSegmentLookup]: { data: [] } },
      new KlaviyoError('write_locked', { endpoint: '/api/segments' })
    )
    expect(await read(locked.c)).toMatchObject({
      active: 8240,
      segment: null,
      problem: 'writes_off'
    })

    const noScope = client(
      { [billingUsagePath]: usage, [savingsSegmentLookup]: { data: [] } },
      new KlaviyoError('missing_scope', {
        endpoint: '/api/segments',
        scope: 'segments:write'
      })
    )
    expect((await read(noScope.c)).problem).toBe('no_segment_access')

    // A refused read of segments is not a missing write permission.
    const noRead = client({
      [billingUsagePath]: usage,
      [savingsSegmentLookup]: new KlaviyoError('missing_scope', {
        endpoint: '/api/segments',
        scope: 'segments:read'
      })
    })
    expect((await read(noRead.c)).problem).toBe('failed')
  })

  it('builds nothing without Klaviyo email metrics, and lets a bad key fail the read', async () => {
    const { c, calls } = client({ [billingUsagePath]: usage })
    expect(
      await read(c, { ...metrics, receivedEmail: null as unknown as string })
    ).toMatchObject({
      active: 8240,
      segment: null,
      problem: 'no_email_metrics'
    })
    expect(calls).toEqual([billingUsagePath])

    const bad = client({
      [billingUsagePath]: new KlaviyoError('bad_key', { endpoint: 'x' })
    })
    await expect(read(bad.c)).rejects.toThrow(KlaviyoError)
  })

  it('stops when the read is out of time', async () => {
    const { c, calls } = client({})
    expect(
      await readBillCheck(c, metrics, 'USD', now, () => false)
    ).toMatchObject({ active: null, segment: null })
    expect(calls).toEqual([])
  })

  it('projects the month from this period’s pace', () => {
    const start = '2026-12-01T00:00:00+00:00'
    const end = '2026-12-31T00:00:00+00:00'
    expect(projectedSends(10_000, start, end, now)).toBe(30_000)
    // The first hours count as two days, never a wild month.
    expect(
      projectedSends(1_000, start, end, Date.parse(start) + 3_600_000)
    ).toBe(15_000)
    expect(projectedSends(10_000, start, end, Date.parse(end) + 1)).toBe(10_000)
    expect(projectedSends(10, null, end, now)).toBeNull()
  })
})
