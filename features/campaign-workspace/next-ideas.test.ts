import { describe, expect, it } from 'vitest'
import type { SentEmail } from '@/features/onboarding/history/facts'
import type { CustomerInsights } from '@/features/audiences/insights'
import { isAnswered, sendQuestions } from './send-brief'
import {
  crossSellMade,
  crossSellPair,
  names,
  nextIdeas,
  type IdeaInput
} from './next-ideas'

let n = 0
const mail = (patch: Partial<SentEmail>): SentEmail => ({
  id: `M${++n}`,
  campaignId: `C${n}`,
  name: null,
  subject: 'Hello there',
  preview: null,
  sentAt: '2026-10-01T15:00:00Z',
  offer: false,
  collecting: false,
  abTest: false,
  strategy: 'static',
  recipients: 5000,
  opens: null,
  clicks: null,
  orders: null,
  revenue: 500,
  revenuePerRecipient: 0.1,
  openRate: null,
  clickRate: null,
  unsubscribeRate: null,
  ...patch
})
const ago = (days: number) =>
  new Date(Date.parse('2026-12-29T15:00:00Z') - days * 86_400_000).toISOString()
const card = (patch: Partial<IdeaInput['cards'][number]>) => ({
  title: 'A campaign',
  subject: null,
  date: null,
  state: 'draft' as const,
  channel: 'email_design' as const,
  ...patch
})
const pairIdea = {
  key: 'next_product',
  name: 'Bought Day Cream, not yet Night Oil',
  why: '',
  rule: 'Ordered Day Cream, never ordered Night Oil',
  people: 800,
  value: null,
  existing: null
}
const insights = (tryIdeas = [pairIdea], complete = true) =>
  ({
    tryIdeas,
    window: { from: '2026-03-03', days: 300, orders: 900, complete }
  }) as Pick<CustomerInsights, 'tryIdeas' | 'window'>
const base: IdeaInput = {
  today: '2026-12-29',
  timezone: 'UTC',
  currency: 'USD',
  sendTime: '09:00',
  weekly: 3,
  sent: [],
  cards: [],
  scheduled: [],
  dates: [],
  products: [
    { id: 'p1', title: 'Day Cream', unitsSold90d: 90 },
    { id: 'p2', title: 'Night Oil', unitsSold90d: 40 },
    { id: 'p3', title: 'Lip Balm - 10 ml', unitsSold90d: 5 }
  ],
  angles: [],
  offers: [
    { code: 'TWENTY', percent: 20 },
    { code: 'TEN', percent: 10 }
  ],
  engaged: { id: 'S1', label: 'Engaged 90 days', people: 12_000 },
  insights: null
}
const ideas = (patch: Partial<IdeaInput>) => nextIdeas({ ...base, ...patch })
const only = (patch: Partial<IdeaInput>, kind: string) =>
  ideas(patch).filter((i) => i.kind === kind)
const valentine = {
  date: '2027-01-12',
  name: 'Valentine’s Day',
  kind: 'holiday' as const,
  source: 'calendar' as const,
  leadDays: 10,
  emailsFrom: '2027-01-02'
}

describe('what to send next', () => {
  it('never suggests an email that one person’s timing starts', () => {
    const timed = [
      'due_second',
      'third_order',
      'overdue',
      'vip_quiet',
      'clicked_not_bought',
      'full_price'
    ].map((key) => ({ ...pairIdea, key }))
    expect(ideas({ insights: insights(timed) })).toEqual([])
  })

  it('fills in every answer of Describe, for the engaged list', () => {
    const [idea] = only({ dates: [valentine] }, 'date')
    expect(idea).toMatchObject({
      title: 'Valentine’s Day',
      audience: 'Engaged 90 days',
      people: 12_000,
      offer: null,
      date: '2027-01-02',
      answers: {
        topic: 'holiday',
        audience: 'S1',
        offer: null,
        time: '09:00',
        holiday: { name: 'Valentine’s Day', date: '2027-01-12' }
      }
    })
    expect(sendQuestions.filter((q) => !isAnswered(q, idea!.answers))).toEqual(
      []
    )
  })

  it('puts no idea on a day he is closed (GROS-SMART-011)', () => {
    const closed = [{ from: '2027-01-01', to: '2027-01-05' }]
    expect(only({ dates: [valentine], closed }, 'date')[0]!.date).toBe(
      '2027-01-06'
    )
    // A sale on a closed day moves to an open one before it.
    const sale = {
      ...valentine,
      name: 'Black Friday',
      kind: 'sale' as const,
      date: '2027-01-08'
    }
    expect(
      only(
        { dates: [sale], closed: [{ from: '2027-01-08', to: '2027-01-09' }] },
        'date'
      )[0]!.date < '2027-01-08'
    ).toBe(true)
    // Closed all the time: nothing is suggested.
    expect(
      ideas({
        dates: [valentine],
        closed: [{ from: '2026-12-29', to: '2027-03-30' }]
      })
    ).toEqual([])
  })

  it('does not repeat a date that is on the calendar', () => {
    const cards = [card({ title: 'Valentines gift guide', date: '2027-01-08' })]
    expect(only({ dates: [valentine], cards }, 'date')).toEqual([])
  })

  it('gives a sale day the smallest code that still works, on the day', () => {
    const sale = {
      ...valentine,
      name: 'Black Friday',
      kind: 'sale' as const,
      date: '2027-01-08'
    }
    const [idea] = only({ dates: [sale] }, 'date')
    expect(idea).toMatchObject({
      date: '2027-01-08',
      offer: { code: 'TEN', percent: 10 }
    })
    const [late] = only(
      {
        dates: [sale],
        offers: [
          { code: 'TEN', percent: 10, expiresAt: '2027-01-02T00:00:00Z' },
          { code: 'TWENTY', percent: 20 }
        ]
      },
      'date'
    )
    expect(late!.offer?.code).toBe('TWENTY')
  })

  it('suggests a new product until an email named it', () => {
    const products = [
      { id: 'p3', title: 'Lip Balm - 10 ml', launchedAt: ago(9) }
    ]
    expect(only({ products }, 'launch')[0]).toMatchObject({
      title: 'Meet Lip Balm',
      answers: { topic: 'new', productIds: ['p3'] }
    })
    const sent = [mail({ subject: 'Say hi to Lip Balm', sentAt: ago(3) })]
    expect(only({ products, sent }, 'launch')).toEqual([])
    const cards = [
      card({
        date: '2027-01-03',
        uses: { productIds: ['p3'], offerCode: null }
      })
    ]
    expect(only({ products, cards }, 'launch')).toEqual([])
  })

  it('suggests a product that came back, not one that came back long ago', () => {
    const at = (days: number) => [
      { id: 'p1', title: 'Day Cream', restockedAt: ago(days) }
    ]
    expect(only({ products: at(2) }, 'restock')[0]?.answers.topic).toBe('stock')
    expect(only({ products: at(40) }, 'restock')).toEqual([])
  })

  it('makes one cross-sell campaign, for its own smaller group', () => {
    const [idea] = only({ insights: insights() }, 'cross_sell')
    expect(idea).toMatchObject({
      title: 'Bought Day Cream? Try Night Oil',
      audience: 'Bought Day Cream, not Night Oil',
      people: 800,
      money: null,
      answers: { audience: '', who: 'Bought Day Cream, not Night Oil' }
    })
    // Once made, never again: a flow takes over.
    const cards = [
      card({ setupTitle: idea!.title, state: 'sent', date: '2026-06-01' })
    ]
    expect(only({ insights: insights(), cards }, 'cross_sell')).toEqual([])
    expect(crossSellMade([idea!.title], crossSellPair(insights())!)).toBe(true)
    // Only the newest orders were read: the group says since when.
    expect(
      only({ insights: insights([pairIdea], false) }, 'cross_sell')[0]!.audience
    ).toBe('Bought Day Cream since Mar 3, not Night Oil')
  })

  it('brings back a past winner with a new take, once', () => {
    const usual = Array.from({ length: 6 }, (_, i) =>
      mail({ sentAt: ago(100 + i * 7) })
    )
    const win = mail({
      subject: 'The 5 minute routine',
      sentAt: ago(120),
      revenuePerRecipient: 0.3
    })
    const sent = [...usual, win]
    const [idea] = only({ sent }, 'winner')
    expect(idea!.title).toBe('A new take on “The 5 minute routine”')
    expect(idea!.why).toContain('$0.30 per person, 3.0 times your usual $0.10')
    const cards = [card({ setupTitle: idea!.title, date: '2027-01-09' })]
    expect(only({ sent, cards }, 'winner')).toEqual([])
    // Too few emails to know what is usual.
    expect(only({ sent: [usual[0]!, win] }, 'winner')).toEqual([])
  })

  it('takes the next approved angle no recent email used', () => {
    const angles = [
      { id: 'a1', words: 'Made in small batches', usedAt: ago(4) },
      { id: 'a2', words: 'Replaces three products', usedAt: null }
    ]
    expect(only({ angles }, 'angle').map((i) => i.title)).toEqual([
      'Replaces three products'
    ])
  })

  it('answers too many offers in a row with an email without one', () => {
    const sent = [2, 5, 8].map((d) => mail({ offer: true, sentAt: ago(d) }))
    const [idea] = only({ sent }, 'gap')
    expect(idea).toMatchObject({ key: 'gap:offers', offer: null })
    expect(idea!.why).toContain('Your last 3 emails')
    const broken = [...sent, mail({ sentAt: ago(1) })]
    const cards = [card({ date: '2027-01-02' })]
    expect(only({ sent: broken, cards }, 'gap')).toEqual([])
  })

  it('picks a free day, within the store’s own number a week', () => {
    const cards = ['2026-12-30', '2027-01-02'].map((date) =>
      card({ date, title: 'Taken' })
    )
    // The 31st and the 1st are free but next to another email.
    const [idea] = only(
      { dates: [{ ...valentine, emailsFrom: '2026-12-30' }], cards },
      'date'
    )
    expect(idea!.date).toBe('2027-01-04')
    const days = ideas({
      dates: [valentine],
      insights: insights(),
      angles: [{ id: 'a', words: 'Small batches', usedAt: null }]
    }).map((i) => i.date)
    expect(new Set(days).size).toBe(days.length)
    expect(days).toEqual([...days].sort())
    const full = ['2026-12-30', '2026-12-31'].map((date) => card({ date }))
    const [later] = only(
      {
        dates: [{ ...valentine, emailsFrom: '2026-12-30' }],
        cards: full,
        weekly: 2
      },
      'date'
    )
    expect(later!.date).toBe('2027-01-06')
  })

  it('reads the whole brief of an email that is not written yet (CAMP-NAME-001)', () => {
    const planned = (brief?: string) =>
      only(
        {
          dates: [valentine],
          cards: [
            {
              title: 'Winter routine',
              subject: null,
              date: '2027-01-04',
              state: 'failed',
              channel: 'email_text',
              brief
            }
          ]
        },
        'date'
      )
    expect(planned()).toHaveLength(1)
    expect(planned('Winter routine: gifts for Valentine’s Day')).toEqual([])
  })

  it('says money only from enough similar emails, never from repeat orders', () => {
    const like = (revenuePerRecipient: number, i: number) =>
      mail({
        subject: `Christmas gifts ${i}`,
        sentAt: ago(300 + i),
        revenuePerRecipient
      })
    const [some] = only(
      { dates: [valentine], sent: [0.1, 0.2, 0.4].map(like) },
      'date'
    )
    expect(some!.money).toEqual({
      words: 'About $2,400',
      from: '3 similar emails made $0.20 per person'
    })
    const [few] = only(
      { dates: [valentine], sent: [0.1, 0.2].map(like) },
      'date'
    )
    expect(few!.money).toBeNull()
    const [unsized] = only(
      {
        dates: [valentine],
        sent: [0.1, 0.2, 0.4].map(like),
        engaged: { ...base.engaged!, people: null }
      },
      'date'
    )
    expect(unsized!.money).toBeNull()
  })

  it('finds a product by whole words, without its size', () => {
    expect(names('New: lip balm!', 'Lip Balm - 10 ml')).toBe(true)
    expect(names('Day Creams are here', 'Day Cream')).toBe(false)
  })

  it('counts a scheduled campaign once, and only what is sent or scheduled', () => {
    const sent = [mail({ offer: true, sentAt: ago(2) })]
    const scheduled = [{ date: '2027-01-03', offer: true }]
    const cards = [
      card({
        date: '2027-01-03',
        state: 'scheduled',
        uses: { productIds: [], offerCode: 'TEN' }
      })
    ]
    expect(only({ sent, scheduled, cards }, 'gap')).toEqual([])
  })

  it('repeats a past sale only with a code for the same percent', () => {
    const sent = [
      ...Array.from({ length: 6 }, (_, i) => mail({ sentAt: ago(100 + i) })),
      mail({
        subject: '20% off everything',
        offer: true,
        sentAt: ago(130),
        revenuePerRecipient: 0.5
      })
    ]
    expect(only({ sent }, 'winner')[0]!.offer).toEqual({
      code: 'TWENTY',
      percent: 20
    })
    expect(
      only({ sent, offers: [{ code: 'TEN', percent: 10 }] }, 'winner')
    ).toEqual([])
    const scheduled = [{ date: '2027-01-02', offer: true }]
    expect(only({ sent, scheduled }, 'winner')).toEqual([])
  })

  it('reads the end of a code in the store’s own time', () => {
    const day = { ...valentine, kind: 'sale' as const, date: '2027-01-08' }
    const [idea] = only(
      {
        timezone: 'America/New_York',
        dates: [day],
        // The end of January 7 in New York.
        offers: [
          { code: 'TEN', percent: 10, expiresAt: '2027-01-08T04:59:00Z' }
        ]
      },
      'date'
    )
    expect(idea!.offer).toBeNull()
  })

  it('makes one idea of New Year’s Eve and New Year’s Day', () => {
    const on = (name: string, date: string) => ({
      ...valentine,
      name,
      date,
      emailsFrom: '2026-12-29'
    })
    const dates = [
      on('New Year’s Eve', '2026-12-31'),
      on('New Year’s Day', '2027-01-01')
    ]
    expect(only({ dates }, 'date')).toHaveLength(1)
  })

  it('calls only a product that sells a best seller, and shows the very product', () => {
    const sent = [mail({ sentAt: ago(3), subject: 'Day Cream' })]
    const products = [
      { id: 'p1', title: 'Day Cream', unitsSold90d: 9 },
      { id: 'p2', title: 'Unsold thing' }
    ]
    expect(only({ sent, products }, 'gap')[0]!.title).toContain('Day Cream')
    const oils = [
      { id: 'x', title: 'Rich Night Oil', unitsSold90d: 9 },
      { id: 'p2', title: 'Night Oil', unitsSold90d: 1 }
    ]
    expect(
      only({ products: oils, insights: insights() }, 'cross_sell')[0]!.answers
        .productIds
    ).toEqual(['p2'])
  })
})
