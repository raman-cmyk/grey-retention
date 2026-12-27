// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { HistorySnapshot } from '@/features/onboarding/history/facts'
import { klaviyoOnlyCards } from './cards'
import { mergeMirror, type MirrorCampaign } from './merge'
import { knowsScheduled, readHistoryMirror } from './read'

const now = Date.parse('2026-12-20T12:00:00Z')

const history: HistorySnapshot = {
  currency: 'USD',
  timezone: 'America/New_York',
  sendsPerWeek: 2,
  usualSendTime: '10:00',
  sent: [
    {
      id: 'OLD1',
      campaignId: 'COLD1',
      name: 'Old send',
      subject: 'Old subject',
      preview: null,
      sentAt: '2026-12-14T15:00:00.000Z',
      offer: false,
      collecting: false,
      abTest: false,
      strategy: 'static',
      recipients: 1000,
      opens: 400,
      clicks: 20,
      orders: 2,
      revenue: 80,
      revenuePerRecipient: 0.08,
      openRate: 0.4,
      clickRate: 0.02,
      unsubscribeRate: 0.001
    }
  ],
  scheduled: [
    {
      id: 'SCH1',
      campaignId: 'CSCH1',
      subject: 'Was scheduled',
      sendAt: '2026-12-19T15:00:00.000Z',
      date: '2026-12-19',
      audienceIds: ['L1'],
      offer: false
    },
    {
      id: 'SCH2',
      campaignId: 'CSCH2',
      subject: 'Still scheduled',
      sendAt: '2026-12-26T15:00:00.000Z',
      date: '2026-12-26',
      audienceIds: ['L1'],
      offer: false
    }
  ],
  flows: [],
  audiences: [],
  flowsRead: true,
  window: { sentDays: 365, sentCap: 300, flowDays: 90 },
  parts: {
    sent: true,
    scheduled: true,
    audiences: true,
    campaignReport: true,
    flows: true,
    flowReport: true,
    lists: true,
    segments: true
  }
}

function row(
  id: string,
  status: MirrorCampaign['status'],
  sendAt: string | null,
  extra: Partial<MirrorCampaign> = {}
): MirrorCampaign {
  return {
    message_id: id,
    campaign_id: `C${id}`,
    status,
    name: `${id} (email)`,
    campaign_name: `Campaign ${id}`,
    subject: `Subject ${id}`,
    preview: null,
    channel: 'email',
    strategy: 'static',
    archived: false,
    ab_test: false,
    content_known: true,
    send_at: sendAt,
    created_in_klaviyo: '2026-12-15T10:00:00.000Z',
    results: null,
    results_at: null,
    seen_at: '2026-12-20T11:00:00.000Z',
    ...extra
  }
}

describe('the history with the mirror merged in', () => {
  it('adds a send from yesterday that the weekly history does not have', () => {
    const merged = mergeMirror(
      history,
      [row('NEW1', 'sent', '2026-12-19T20:00:00.000Z')],
      now
    )
    expect(merged.sent.map((e) => e.id)).toEqual(['NEW1', 'OLD1'])
    expect(merged.sent[0]).toMatchObject({
      name: 'Campaign NEW1',
      collecting: true,
      revenue: null
    })
  })

  it('takes the daily report’s newer results for a send it already has', () => {
    const merged = mergeMirror(
      history,
      [
        row('OLD1', 'sent', '2026-12-14T15:00:00.000Z', {
          results: {
            recipients: 1200,
            conversions: 5,
            conversion_value: 210.5
          },
          results_at: '2026-12-20T01:00:00.000Z'
        })
      ],
      now
    )
    expect(merged.sent[0]).toMatchObject({
      id: 'OLD1',
      name: 'Old send',
      recipients: 1200,
      orders: 5,
      revenue: 210.5
    })
  })

  it('moves a send Klaviyo now lists as sent out of the scheduled days', () => {
    const merged = mergeMirror(
      history,
      [
        row('SCH1', 'sent', '2026-12-19T15:00:00.000Z'),
        row('SCH2', 'scheduled', '2026-12-27T15:00:00.000Z'),
        row('NEWX', 'scheduled', '2026-12-29T15:00:00.000Z')
      ],
      now
    )
    expect(merged.scheduled.map((e) => [e.id, e.date])).toEqual([
      ['SCH2', '2026-12-27'],
      ['NEWX', '2026-12-29']
    ])
    // The stored history has no names: the mirror adds them.
    expect(merged.scheduled[1]!.name).toBe('Campaign NEWX')
    expect(merged.scheduled[0]).toMatchObject({
      name: 'Campaign SCH2',
      subject: 'Subject SCH2'
    })
    // The audience it was read with stays.
    expect(merged.scheduled[0]!.audienceIds).toEqual(['L1'])
    expect(merged.sent.map((e) => e.id)).toContain('SCH1')
  })

  it('drops a scheduled send that went back to draft or was cancelled', () => {
    const merged = mergeMirror(
      history,
      [row('SCH2', 'draft', '2026-12-26T15:00:00.000Z')],
      now
    )
    expect(merged.scheduled.map((e) => e.id)).toEqual(['SCH1'])
  })

  it('drops a scheduled email deleted in Klaviyo once every scheduled one was read', () => {
    const rows = [row('SCH2', 'scheduled', '2026-12-26T15:00:00.000Z')]
    const ids = (all: boolean, list = rows) =>
      mergeMirror(history, list, now, all).scheduled.map((e) => e.id)
    expect(ids(true)).toEqual(['SCH2'])
    // The last scheduled email deleted: the mirror has no rows at all.
    expect(ids(true, [])).toEqual([])
    // Not known to be complete: nothing disappears.
    expect(ids(false)).toEqual(['SCH1', 'SCH2'])
  })

  it('trusts a missing email only after a full, working, newer pull', () => {
    const readAt = '2026-12-20T10:00:00.000Z'
    const ok = {
      pulled_at: '2026-12-20T11:00:00.000Z',
      state: 'ready' as const,
      reason: null
    }
    expect(knowsScheduled(ok, readAt)).toBe(true)
    expect(knowsScheduled({ ...ok, reason: 'draft:rejected' }, readAt)).toBe(
      true
    )
    expect(knowsScheduled(null, readAt)).toBe(false)
    expect(knowsScheduled({ ...ok, state: 'failed' }, readAt)).toBe(false)
    expect(
      knowsScheduled(
        { ...ok, reason: 'scheduled:partial,scheduled:rejected' },
        readAt
      )
    ).toBe(false)
    // The pull may have begun before the history was read.
    expect(
      knowsScheduled({ ...ok, pulled_at: '2026-12-20T10:01:00.000Z' }, readAt)
    ).toBe(false)
  })

  it('keeps every scheduled email when the mirror itself cannot be read', async () => {
    const answer = (table: string) =>
      table === 'klaviyo_campaign_syncs'
        ? {
            data: {
              pulled_at: '2026-12-20T11:00:00.000Z',
              results_at: null,
              state: 'ready',
              reason: null
            },
            error: null
          }
        : { data: null, error: { code: '57014' } }
    const db = {
      from: (table: string) => {
        const q: Record<string, unknown> = {}
        for (const k of ['select', 'eq', 'in', 'order']) q[k] = () => q
        q.limit = async () => answer(table)
        q.maybeSingle = async () => answer(table)
        return q
      }
    }
    expect(
      await readHistoryMirror(db as never, 't', '2026-12-20T10:00:00.000Z')
    ).toEqual({ rows: [], allScheduled: false })
  })

  it('leaves the history as it is with no mirror rows', () => {
    expect(mergeMirror(history, [], now)).toBe(history)
  })
})

describe('Klaviyo-only calendar cards', () => {
  const options = {
    month: '2026-12',
    timezone: 'America/New_York',
    today: '2026-12-20',
    known: new Set(['CGROS']),
    now
  }

  it('shows the owner’s Klaviyo drafts, dated or recent', () => {
    const cards = klaviyoOnlyCards(
      [
        row('D1', 'draft', '2026-12-23T15:00:00.000Z'),
        row('D2', 'draft', null),
        row('D3', 'draft', null, {
          created_in_klaviyo: '2026-10-01T10:00:00.000Z'
        })
      ],
      options
    )
    expect(cards.map((c) => [c.id, c.date, c.statusLabel])).toEqual([
      ['klaviyo-draft-D1', '2026-12-23', 'Draft in Klaviyo'],
      ['klaviyo-draft-D2', null, 'Draft in Klaviyo']
    ])
    expect(cards[0]).toMatchObject({
      state: 'draft',
      klaviyoStatus: 'draft',
      href: 'https://www.klaviyo.com/campaign/CD1/wizard'
    })
  })

  it('shows sends in progress and cancelled sends on their day', () => {
    const cards = klaviyoOnlyCards(
      [
        row('G1', 'sending', '2026-12-20T15:00:00.000Z'),
        row('X1', 'cancelled', '2026-12-18T15:00:00.000Z'),
        row('X2', 'cancelled', '2026-11-18T15:00:00.000Z')
      ],
      options
    )
    expect(cards.map((c) => [c.id, c.state, c.statusLabel])).toEqual([
      ['klaviyo-sending-G1', 'scheduled', 'Sending now'],
      ['klaviyo-cancelled-X1', 'draft', 'Cancelled in Klaviyo']
    ])
  })

  it('never shows a GROS email twice, an archived campaign or an SMS', () => {
    const cards = klaviyoOnlyCards(
      [
        row('GROS', 'draft', '2026-12-22T15:00:00.000Z'),
        row('A1', 'draft', '2026-12-22T15:00:00.000Z', { archived: true }),
        row('M1', 'draft', '2026-12-22T15:00:00.000Z', { channel: 'sms' })
      ],
      options
    )
    expect(cards).toEqual([])
  })
})
