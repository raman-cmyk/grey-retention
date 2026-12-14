import { afterEach, describe, expect, it, vi } from 'vitest'
import { klaviyoClient, type KlaviyoTransport } from './client'
import {
  isSavingsDefinition,
  savingsSegmentBody,
  savingsSegmentName,
  suppressSegmentBody
} from './savings'

vi.mock('server-only', () => ({}))

const key = 'pk_' + 'a'.repeat(34)
const metrics = {
  receivedEmail: 'RcvEml',
  openedEmail: 'OpnEml',
  clickedEmail: 'ClkEml',
  placedOrders: ['PlcdOr', 'ApiOrd']
}

function recording() {
  const sent: { method: string; url: string; body?: string }[] = []
  const transport: KlaviyoTransport = async (request) => {
    sent.push({ method: request.method, url: request.url, body: request.body })
    return { status: 201, headers: {}, body: '{"data":{"id":"Seg123"}}' }
  }
  return { sent, transport }
}

afterEach(() => vi.unstubAllEnvs())

describe('GROS savings segment (AUD-HOME-002)', () => {
  it('builds one AND group per rule: can get email, 5+ received, no opens, clicks or orders', () => {
    const body = savingsSegmentBody(metrics)
    expect(body.data.attributes.name).toBe(savingsSegmentName)
    const groups = body.data.attributes.definition.condition_groups
    expect(groups).toHaveLength(6)
    expect(groups.every((g) => g.conditions.length === 1)).toBe(true)
    expect(groups[0]!.conditions[0]).toEqual({
      type: 'profile-marketing-consent',
      consent: {
        channel: 'email',
        can_receive_marketing: true,
        consent_status: { subscription: 'any' }
      }
    })
    const rules = groups.slice(1).map((g) => {
      const c = g.conditions[0] as {
        metric_id: string
        measurement_filter: { operator: string; value: number }
        timeframe_filter: unknown
      }
      expect(c.timeframe_filter).toEqual({
        type: 'date',
        operator: 'in-the-last',
        unit: 'day',
        quantity: 180
      })
      return `${c.metric_id} ${c.measurement_filter.operator} ${c.measurement_filter.value}`
    })
    expect(rules).toEqual([
      'RcvEml greater-than-or-equal 5',
      'OpnEml equals 0',
      'ClkEml equals 0',
      'PlcdOr equals 0',
      'ApiOrd equals 0'
    ])
    expect(
      savingsSegmentBody({ ...metrics, placedOrders: [] }).data.attributes
        .definition.condition_groups
    ).toHaveLength(4)
  })

  it("recognises GROS's own rules, as Klaviyo returns them, and nothing else", () => {
    const definition = savingsSegmentBody(metrics).data.attributes.definition
    expect(isSavingsDefinition(definition)).toBe(true)
    // Klaviyo may add empty optional fields on the way back.
    const echoed = JSON.parse(
      JSON.stringify(definition).replaceAll(
        '"measurement":"count"',
        '"measurement":"count","metric_filters":null'
      )
    )
    expect(isSavingsDefinition(echoed)).toBe(true)
    const groups = definition.condition_groups
    // Everyone who can get email, under the GROS name.
    expect(isSavingsDefinition({ condition_groups: [groups[0]] })).toBe(false)
    // Opens no longer required to be zero.
    const opened = structuredClone(definition)
    ;(
      opened.condition_groups[2]!.conditions[0] as {
        measurement_filter: { value: number }
      }
    ).measurement_filter.value = 3
    expect(isSavingsDefinition(opened)).toBe(false)
    // Two rules in one group are joined with OR in Klaviyo.
    const merged = {
      condition_groups: [
        groups[0],
        groups[1],
        {
          conditions: [...groups[2]!.conditions, ...groups[3]!.conditions]
        }
      ]
    }
    expect(isSavingsDefinition(merged)).toBe(false)
    expect(isSavingsDefinition(null)).toBe(false)
  })

  it('refuses ids that are not Klaviyo ids', () => {
    expect(() =>
      savingsSegmentBody({ ...metrics, openedEmail: 'a"b' })
    ).toThrow()
    expect(() => suppressSegmentBody('../lists')).toThrow()
    expect(suppressSegmentBody('Seg123')).toEqual({
      data: {
        type: 'profile-suppression-bulk-create-job',
        attributes: {},
        relationships: { segment: { data: { type: 'segment', id: 'Seg123' } } }
      }
    })
  })

  it('sends exactly these bodies once writing is unlocked', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
    const { sent, transport } = recording()
    const c = klaviyoClient(key, { transport })
    await c.createSavingsSegment!(metrics)
    await c.suppressSavingsSegment!('Seg123')
    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual([
      'POST https://a.klaviyo.com/api/segments',
      'POST https://a.klaviyo.com/api/profile-suppression-bulk-create-jobs'
    ])
    expect(JSON.parse(sent[0]!.body!)).toEqual(savingsSegmentBody(metrics))
    expect(JSON.parse(sent[1]!.body!)).toEqual(suppressSegmentBody('Seg123'))
  })

  it('writes nothing while the write lock is on, and nothing with a bad id', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', '')
    const { sent, transport } = recording()
    const c = klaviyoClient(key, { transport })
    await expect(c.createSavingsSegment!(metrics)).rejects.toMatchObject({
      kind: 'write_locked'
    })
    await expect(c.suppressSavingsSegment!('Seg123')).rejects.toMatchObject({
      kind: 'write_locked'
    })
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
    await expect(c.suppressSavingsSegment!('x/y')).rejects.toMatchObject({
      kind: 'rejected'
    })
    expect(sent).toEqual([])
  })
})
