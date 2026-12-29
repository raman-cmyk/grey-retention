import { beforeEach, describe, expect, it, vi } from 'vitest'
import { KlaviyoError } from '@/lib/providers/klaviyo/client'
import {
  savingsSegmentBody,
  savingsSegmentName,
  segmentCheckPath
} from '@/lib/providers/klaviyo/savings'

vi.mock('server-only', () => ({}))
const auth = vi.hoisted(() => ({ requireRequestContext: vi.fn() }))
const member = vi.hoisted(() => ({ createClient: vi.fn() }))
const service = vi.hoisted(() => ({ createServiceClient: vi.fn() }))
const env = vi.hoisted(() => ({ klaviyo: 'live' }))
const klaviyo = vi.hoisted(() => ({
  get: vi.fn(),
  suppressSavingsSegment: vi.fn(),
  made: [] as string[]
}))
vi.mock('@/features/auth/application/request-context', () => auth)
vi.mock('@/lib/supabase/server', () => member)
vi.mock('@/lib/supabase/service', () => service)
vi.mock('@/features/connections/live-klaviyo', () => ({
  klaviyoMode: () => env.klaviyo,
  revisionOk: () => true
}))
vi.mock('@/lib/providers/klaviyo/client', async (original) => ({
  ...(await original<typeof import('@/lib/providers/klaviyo/client')>()),
  klaviyoClient: (key: string) => {
    klaviyo.made.push(key)
    return {
      get: klaviyo.get,
      suppressSavingsSegment: klaviyo.suppressSavingsSegment
    }
  }
}))

import { suppressUnengaged } from './suppress-unengaged'

const tenant = '00000000-0000-4000-8000-000000000101'
const definition = savingsSegmentBody({
  receivedEmail: 'RcvEml',
  openedEmail: 'OpnEml',
  clickedEmail: 'ClkEml',
  placedOrders: ['PlcdOr']
}).data.attributes.definition
const segment = (over: Record<string, unknown> = {}) => ({
  data: {
    type: 'segment',
    id: 'Seg123',
    attributes: {
      name: savingsSegmentName,
      definition,
      is_processing: false,
      profile_count: 3120,
      ...over
    }
  }
})

let rows: Record<string, unknown>
const asked: { table: string; eq: [string, unknown][] }[] = []
function memberClient() {
  return {
    from: (table: string) => {
      const query = { table, eq: [] as [string, unknown][] }
      asked.push(query)
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => {
          query.eq.push([column, value])
          return chain
        },
        maybeSingle: async () => ({ data: rows[table] ?? null, error: null })
      }
      return chain
    }
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  asked.length = 0
  klaviyo.made.length = 0
  env.klaviyo = 'live'
  auth.requireRequestContext.mockResolvedValue({
    tenantId: tenant,
    userId: 'user-1',
    tenantRole: 'owner'
  })
  rows = {
    workspace_connections: { mode: 'live', status: 'connected' },
    customer_insights: {
      insights: {
        v: 1,
        empty: true,
        readAt: '2026-12-14T00:00:00Z',
        segments: null,
        lists: null,
        bill: { segment: { id: 'Seg123', people: 3120 } }
      }
    }
  }
  member.createClient.mockResolvedValue(memberClient())
  service.createServiceClient.mockReturnValue({
    rpc: vi.fn(async () => ({ data: 'pk_key', error: null }))
  })
  klaviyo.get.mockResolvedValue(segment())
  klaviyo.suppressSavingsSegment.mockResolvedValue({ data: { id: 'job' } })
})

describe('suppressing the never-engages segment (AUD-HOME-002)', () => {
  it('suppresses the stored GROS segment once, for the confirmed count', async () => {
    expect(await suppressUnengaged({ people: 3120 })).toEqual({
      ok: true,
      people: 3120
    })
    expect(auth.requireRequestContext).toHaveBeenCalledWith('client')
    expect(klaviyo.get).toHaveBeenCalledWith(
      segmentCheckPath('Seg123'),
      'segments:read'
    )
    expect(klaviyo.suppressSavingsSegment).toHaveBeenCalledTimes(1)
    expect(klaviyo.suppressSavingsSegment).toHaveBeenCalledWith('Seg123')
    // Every read is scoped to the signed-in workspace.
    for (const query of asked)
      expect(query.eq).toContainEqual(['tenant_id', tenant])
  })

  it('works for a live store with ADAPTER_MODE=fake (KLV-LIVE-003)', async () => {
    vi.stubEnv('ADAPTER_MODE', 'fake')
    try {
      expect((await suppressUnengaged({ people: 3120 })).ok).toBe(true)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('refuses staff (and admins on a support visit) before reading anything', async () => {
    auth.requireRequestContext.mockResolvedValue({
      tenantId: tenant,
      userId: 'u',
      tenantRole: 'staff'
    })
    expect(await suppressUnengaged({ people: 3120 })).toMatchObject({
      ok: false
    })
    expect(member.createClient).not.toHaveBeenCalled()
    expect(klaviyo.suppressSavingsSegment).not.toHaveBeenCalled()
  })

  it('refuses bad input, sample mode and sample connections', async () => {
    for (const input of [undefined, { people: 0 }, { people: 1.5 }, 'x'])
      expect((await suppressUnengaged(input)).ok).toBe(false)
    env.klaviyo = 'sample'
    expect((await suppressUnengaged({ people: 3120 })).ok).toBe(false)
    env.klaviyo = 'live'
    rows.workspace_connections = { mode: 'sample', status: 'connected' }
    expect((await suppressUnengaged({ people: 3120 })).ok).toBe(false)
    expect(klaviyo.suppressSavingsSegment).not.toHaveBeenCalled()
  })

  it('refuses without a stored segment, or when Klaviyo no longer matches what was confirmed', async () => {
    rows.customer_insights = { insights: null }
    expect(await suppressUnengaged({ people: 3120 })).toMatchObject({
      ok: false,
      message: expect.stringContaining('not found these profiles')
    })
    rows.customer_insights = {
      insights: {
        v: 1,
        empty: true,
        readAt: 'x',
        segments: null,
        lists: null,
        bill: { segment: { id: 'Seg123', people: 3120 } }
      }
    }
    const cases: [unknown, string][] = [
      [segment({ name: 'Renamed' }), 'gone from Klaviyo'],
      [segment({ is_processing: true }), 'still counting'],
      [segment({ profile_count: 0 }), 'Nobody is in the segment'],
      [segment({ profile_count: 3500 }), 'Klaviyo now counts 3,500 profiles'],
      [
        segment({
          definition: { condition_groups: [definition.condition_groups[0]] }
        }),
        'changed the rules'
      ]
    ]
    for (const [answer, words] of cases) {
      klaviyo.get.mockResolvedValueOnce(answer)
      const result = await suppressUnengaged({ people: 3120 })
      expect(result).toMatchObject({ ok: false })
      expect(!result.ok && result.message).toContain(words)
    }
    expect(klaviyo.suppressSavingsSegment).not.toHaveBeenCalled()
  })

  it('says plainly why Klaviyo refused', async () => {
    const cases: [KlaviyoError['kind'], string][] = [
      ['missing_scope', 'Profiles and Subscriptions'],
      ['write_locked', 'switched off'],
      ['bad_key', 'Reconnect Klaviyo'],
      ['rate_limited', 'slow down'],
      ['unavailable', 'trying again is safe'],
      ['rejected', 'Nothing changed']
    ]
    for (const [kind, words] of cases) {
      klaviyo.suppressSavingsSegment.mockRejectedValueOnce(
        new KlaviyoError(kind, { endpoint: '/api/x' })
      )
      const result = await suppressUnengaged({ people: 3120 })
      expect(!result.ok && result.message).toContain(words)
    }
  })
})
