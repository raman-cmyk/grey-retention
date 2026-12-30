import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import type { ResultLine } from '@/features/results/read-model'
import {
  klaviyoClient,
  type KlaviyoTransport
} from '@/lib/providers/klaviyo/client'
import type {
  FlowAction,
  FlowDefinition
} from '@/lib/providers/klaviyo/flow-definitions'
import { readFlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import { journeyFlowBody } from '@/lib/providers/klaviyo/journey-flow'
import { changeOf, codesIn, swapOffer, versionB, type Letter } from './change'
import { judge, type SideCounts } from './fair'
import { choiceOf, ideasFrom, openIdeas, optionsFor } from './ideas'
import { keepSide } from './keep'
import { campaignLine, popupLines } from './read'
import { sameTest, sideCounts, splitOf } from './split'

const change = {
  from: { code: 'BACK15', percent: 15 },
  to: { code: 'BACK10', percent: 10 }
}
const offer = changeOf('offer', change)!
const letter = (html: string, over: Partial<Letter> = {}): Letter => ({
  position: 1,
  subject: '15% off, just for you',
  preview: 'Use BACK15',
  html,
  ...over
})
const html = (words: string) =>
  `<style>.a{width:15%}</style><table width="15%"><tr><td style="width:15%">${words}</td></tr></table>`
const flowId = '1a2b3c4d-0000-4000-8000-000000000901'

describe('version B of an offer', () => {
  it('changes the words, the code and the link, never the layout', () => {
    const made = swapOffer(
      html(
        'Take 15&nbsp;% off with BACK15. <a href="https://s.example/discount/BACK15?w=15%25" title="15% off">Shop</a> 115% better'
      ),
      change
    )
    expect(made).toEqual({
      changed: true,
      html: html(
        'Take 10&nbsp;% off with BACK10. <a href="https://s.example/discount/BACK10?w=15%25" title="10% off">Shop</a> 115% better'
      )
    })
  })
  it('changes the words Outlook reads as well', () => {
    expect(
      swapOffer(
        '<!--[if mso]><b>15% off</b><![endif]--><!-- 15% note --><p>BACK15</p>',
        change
      )
    ).toMatchObject({
      html: '<!--[if mso]><b>10% off</b><![endif]--><!-- 15% note --><p>BACK10</p>'
    })
  })
  it.each([
    [
      'a picture that shows it',
      '<img src="a.png" alt="15% off"> BACK15',
      'picture'
    ],
    ['a percent cut in two tags', '<b>15</b><i>%</i> BACK15', 'left'],
    ['a code cut in two tags', '<b>BACK</b>15 off', 'left'],
    ['a price with it taken off', 'BACK15 $48.00 now $40.80', 'price'],
    ['a price in euros', 'BACK15 48,00 € jetzt 40,80 €', 'price'],
    ['a price in pounds', 'BACK15 &pound;48.00 now &pound;40.80', 'price'],
    ['the amount saved', 'BACK15 $48.00, you save $7.20', 'price'],
    ['the percent as a word', 'Fifteen percent off with BACK15', 'left'],
    ['the percent in another language', '15 Prozent mit BACK15', 'left'],
    ['the sign in front', '%15 BACK15', 'left'],
    ['the same number elsewhere', '15 days. BACK15', 'left'],
    ['a percent that is no offer', '15% merino. BACK15', 'left'],
    ['the code in other letters', 'BACK15 or back15', 'left'],
    [
      'a link without quotes',
      '<a href=https://s.example/discount/BACK15>BACK15</a>',
      'left'
    ]
  ])('refuses %s', (_, words, problem) => {
    expect(swapOffer(html(words), change)).toEqual({ problem })
  })
  it('needs the code in the flow, and leaves a longer code alone', () => {
    expect(versionB([letter(html('BACK150 and 15% off'))], offer)).toEqual({
      problem: 'No message of this flow has the code BACK15.'
    })
  })
  it('never takes a word for the code', () => {
    const thanks = {
      from: { code: 'THANKS', percent: 15 },
      to: { code: 'SAVE10', percent: 10 }
    }
    const link = '<a href="https://s.example/pages/thanks">See</a>'
    expect(swapOffer(html(`${link} 15% off: THANKS`), thanks)).toMatchObject({
      html: html(`${link} 10% off: SAVE10`)
    })
    expect(
      swapOffer(html('Thanks for your order. 15% off: THANKS'), thanks)
    ).toEqual({ problem: 'left' })
    expect(
      codesIn([letter(html('Thanks for your order'))], [thanks.from])
    ).toEqual([])
  })
  it('looks at subjects and texts as closely', () => {
    const text = (words: string) =>
      letter('', { channel: 'text', html: null, text: words })
    expect(
      versionB([text('Was $48.00, now $40.80 with BACK15')], offer)
    ).toHaveProperty('problem')
    expect(
      versionB([letter(html('BACK15'), { subject: 'Fifteen percent!' })], offer)
    ).toHaveProperty('problem')
  })
  it('changes subject, preview and texts too', () => {
    const made = versionB(
      [
        letter(html('BACK15')),
        letter('', {
          position: 2,
          channel: 'text',
          html: null,
          subject: null,
          preview: null,
          text: 'BACK15 gives 15% off'
        })
      ],
      offer
    )
    expect(made).toMatchObject({
      messages: [
        { subject: '10% off, just for you', preview: 'Use BACK10' },
        { text: 'BACK10 gives 10% off' }
      ]
    })
  })
})

describe('a subject test', () => {
  it('changes only the first email, and refuses code and the same subject', () => {
    const all = [letter('<p>1</p>'), letter('<p>2</p>', { position: 2 })]
    const b = changeOf('subject', { subject: 'Still yours?', preview: '' })!
    expect(versionB(all, b)).toEqual({
      messages: [{ ...all[0], subject: 'Still yours?', preview: '' }, all[1]]
    })
    expect(changeOf('subject', { subject: 'Hi {{ name }}', preview: '' })).toBe(
      null
    )
    expect(
      versionB(
        all,
        changeOf('subject', { subject: all[0]!.subject, preview: '' })!
      )
    ).toHaveProperty('problem')
  })
})

it('a subject never promises what its email does not', () => {
  const b = changeOf('subject', { subject: 'Your 15% off', preview: '' })!
  expect(versionB([letter(html('15% off'))], b)).toHaveProperty('messages')
  expect(
    versionB([letter(html('10% off'), { subject: 'Hi', preview: '' })], b)
  ).toEqual({ problem: 'Version B says 15%, but the email does not.' })
})

describe('when a test has an answer', () => {
  const now = new Date('2026-12-30T00:00:00Z')
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000)
  const c = (
    a: [number, number, number | null],
    b: [number, number, number | null]
  ): SideCounts => ({
    a: { people: a[0], goals: a[1], sales: a[2] },
    b: { people: b[0], goals: b[1], sales: b[2] }
  })
  it('names no winner before there are enough people, goals and days', () => {
    expect(
      judge(c([400, 10, 0], [410, 80, 0]), 'orders', ago(30), now)
    ).toMatchObject({ state: 'running', left: '400 of 500 people per version' })
    expect(
      judge(c([600, 1, 0], [600, 30, 0]), 'orders', ago(30), now)
    ).toMatchObject({ state: 'running', left: '31 of 40 orders' })
    expect(
      judge(c([900, 20, 0], [900, 90, 0]), 'orders', ago(5), now)
    ).toMatchObject({ state: 'running', left: 'Day 5 of 14' })
  })
  it('names one only when it is nearly sure', () => {
    // 97% sure: enough for a popup, too little for weeks of daily looks.
    expect(
      judge(c([1000, 50, 100], [1000, 70, 200]), 'orders', ago(20), now)
    ).toMatchObject({ state: 'running', left: 'No clear difference yet' })
    expect(
      judge(c([1000, 50, 100], [1000, 100, 200]), 'orders', ago(20), now)
    ).toEqual({
      state: 'answer',
      winner: 'b',
      reason: 'Version B got 100% more orders per person.'
    })
    expect(
      judge(c([1000, 100, 200], [1000, 50, 100]), 'orders', ago(20), now)
    ).toMatchObject({ winner: 'a' })
  })
  it('leaves the choice to the owner when more orders brought less money', () => {
    expect(
      judge(c([1000, 50, 5000], [1000, 100, 4000]), 'orders', ago(20), now)
    ).toMatchObject({
      state: 'answer',
      winner: null,
      reason: expect.stringContaining('less money per person')
    })
  })
  it('stops an uneven split, and ends after twelve weeks', () => {
    expect(
      judge(c([900, 50, 0], [600, 100, 0]), 'orders', ago(20), now).state
    ).toBe('ended')
    expect(judge(c([90, 5, 0], [90, 9, 0]), 'orders', ago(84), now)).toEqual({
      state: 'ended',
      reason: 'Not enough people in 12 weeks for a fair answer.'
    })
    expect(
      judge(c([900, 50, 0], [900, 52, 0]), 'orders', ago(84), now)
    ).toMatchObject({ state: 'answer', winner: null })
  })
})

const body = (over: object = {}) =>
  journeyFlowBody({
    name: 'GROS · Left a cart (1a2b3c4d)',
    start: { type: 'metric', id: 'Added1' },
    stopMetricIds: ['Order1'],
    reentryDays: 30,
    smartSending: true,
    emails: [1, 24].map((afterHours, i) => ({
      afterHours,
      templateId: `TplA${i}`,
      subject: `A${i}`,
      preview: ''
    })),
    test: {
      emails: [0, 1].map((i) => ({
        templateId: `TplB${i}`,
        subject: `B${i}`,
        preview: ''
      }))
    },
    ...over
  }).data.attributes.definition

/** The flow as Klaviyo gives it back: real ids, and an id for each message. */
async function inKlaviyo(definition: ReturnType<typeof body>, percent = 50) {
  const text = JSON.stringify(definition)
    .replaceAll('"temporary_id"', '"id"')
    .replaceAll('"percentage":50', `"percentage":${percent}`)
  const read = JSON.parse(text)
  for (const a of read.actions)
    if (a.data?.message) a.data.message.id = `M-${a.id}`
  const transport: KlaviyoTransport = async () => ({
    status: 200,
    headers: {},
    body: JSON.stringify({
      data: {
        type: 'flow',
        id: 'Flw1',
        attributes: { name: 'x', status: 'live', definition: read }
      }
    })
  })
  return readFlowDefinition(
    klaviyoClient(`pk_${'0'.repeat(34)}`, { transport }),
    'Flw1'
  )
}

describe('the split in the flow', () => {
  it('sends a random half through each version at the same times', () => {
    const { actions, entry_action_id } = body()
    expect(entry_action_id).toBe('gros-split')
    const split = actions.find((a) => a.temporary_id === 'gros-split')
    expect(split).toMatchObject({
      type: 'conditional-split',
      links: { next_if_true: 'gros-wait-1', next_if_false: 'gros-b-wait-1' },
      data: {
        profile_filter: {
          condition_groups: [
            { conditions: [{ type: 'profile-sample', percentage: 50 }] }
          ]
        }
      }
    })
    const of = (id: string) => actions.find((a) => a.temporary_id === id)!
    expect(of('gros-b-wait-1').data).toEqual(of('gros-wait-1').data)
    expect(of('gros-b-email-2')).toMatchObject({
      links: { next: null },
      data: {
        status: 'draft',
        message: { name: 'Email 2 B', template_id: 'TplB1', subject_line: 'B1' }
      }
    })
    // Every message asks for consent, version B's too.
    const filters = actions.flatMap(
      (a) =>
        (a.data as { message?: { additional_filters: unknown } } | undefined)
          ?.message?.additional_filters ?? []
    )
    expect(filters).toHaveLength(4)
    expect(new Set(filters.map((f) => JSON.stringify(f))).size).toBe(1)
    const ids = actions.map((a) => a.temporary_id)
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('comes after the wait for a product to be back', () => {
    const { actions, entry_action_id } = body({ restock: true })
    expect(entry_action_id).toBe('gros-back')
    expect(actions[0]!.links).toEqual({ next: 'gros-split' })
  })
  it('refuses a version B with another number of messages', () => {
    expect(() =>
      body({
        test: { emails: [{ templateId: 'T', subject: 'x', preview: '' }] }
      })
    ).toThrow()
  })
  it('is found again, and counts a person once', async () => {
    const split = splitOf(await inKlaviyo(body()))!
    expect(split).toMatchObject({ id: 'gros-split', percent: 50 })
    const t = (
      sent: number,
      clicked: number,
      sales: number,
      ordered?: number
    ) => ({
      sent,
      delivered: sent,
      clicked,
      sales,
      ...(ordered === undefined ? {} : { ordered })
    })
    const totals = new Map([
      ['M-gros-email-1', t(100, 20, 300, 4)],
      ['M-gros-email-2', t(80, 9, 100, 2)],
      ['M-gros-b-email-1', t(104, 30, 200, 5)]
    ])
    expect(sideCounts(split, totals, 'orders')).toEqual({
      a: { people: 100, goals: 6, sales: 400 },
      b: { people: 104, goals: 5, sales: 200 }
    })
    expect(sideCounts(split, totals, 'clicks')?.b.goals).toBe(30)
    // Klaviyo did not say who ordered: unknown, never zero.
    totals.set('M-gros-email-2', t(80, 9, 100))
    expect(sideCounts(split, totals, 'orders')).toBeNull()
    expect(sideCounts(split, null, 'clicks')).toBeNull()
  })
  it('measures the first email, also when a text comes before it', async () => {
    const texts = [{ afterHours: 0, body: 'Hi\nhttps://s.example/a' }]
    const split = splitOf(
      await inKlaviyo(
        body({
          texts,
          test: {
            emails: [0, 1].map((i) => ({
              templateId: `TplB${i}`,
              subject: `B${i}`,
              preview: ''
            })),
            texts: ['Hi\nhttps://s.example/a']
          }
        })
      )
    )!
    expect(split.a.map((m) => m.channel)).toEqual(['text', 'email', 'email'])
    const t = (sent: number, clicked: number, ordered: number) => ({
      sent,
      delivered: sent,
      clicked,
      sales: 0,
      ordered
    })
    const totals = new Map(
      [split.a, split.b].flatMap((side, i) => [
        [side[0]!.messageId!, t(600, 50, 60)] as const,
        [side[1]!.messageId!, t(6000, i ? 300 : 200, 120)] as const
      ])
    )
    expect(sideCounts(split, totals, 'clicks')).toMatchObject({
      a: { people: 6000, goals: 200 },
      b: { people: 6000, goals: 300 }
    })
    expect(sideCounts(split, totals, 'orders')).toMatchObject({
      a: { people: 6000, goals: 180 }
    })
  })
  it('knows when one version was changed in Klaviyo', async () => {
    const split = splitOf(await inKlaviyo(body()))!
    const subjects = (a: string[], b: string[]) => ({
      a: split.a.map((m, i) => ({ ...m, subject: a[i]! })),
      b: split.b.map((m, i) => ({ ...m, subject: b[i]! }))
    })
    expect(
      sameTest(subjects(['15% off', 'Hi'], ['10% off', 'Hi']), offer)
    ).toBe(true)
    expect(
      sameTest(subjects(['15% off', 'Hi'], ['20% off', 'Hi']), offer)
    ).toBe(false)
    expect(sameTest({ a: split.a, b: split.b.slice(0, 1) }, offer)).toBe(false)
    const other = changeOf('subject', { subject: 'New', preview: '' })!
    expect(sameTest(subjects(['Old', 'Hi'], ['New', 'Hi']), other)).toBe(true)
    expect(sameTest(subjects(['Old', 'Hi'], ['New', 'Yo']), other)).toBe(false)
  })
  it('is not another split the owner made', async () => {
    const flow = await inKlaviyo(body())
    const split = flow.actions.get('gros-split') as Extract<
      FlowAction,
      { kind: 'split' }
    >
    const other: FlowDefinition = {
      ...flow,
      actions: new Map(flow.actions).set('gros-split', {
        ...split,
        rule: [[{ type: 'profile-property' }]]
      })
    }
    expect(splitOf(other)).toBeNull()
  })
})

describe('using one version for everyone', () => {
  function account(options: { ignores?: boolean; locked?: boolean } = {}) {
    let percent = 50
    const sent: { method: string; body: unknown }[] = []
    const definition = JSON.parse(
      JSON.stringify(body()).replaceAll('"temporary_id"', '"id"')
    )
    const transport: KlaviyoTransport = async ({ method, url, body: raw }) => {
      const path = new URL(url).pathname
      const split = definition.actions.find(
        (a: { id: string }) => a.id === 'gros-split'
      )
      if (method !== 'GET') {
        const payload = JSON.parse(raw!)
        sent.push({ method, body: payload })
        if (!options.ignores)
          percent =
            payload.data.attributes.definition.data.profile_filter
              .condition_groups[0].conditions[0].percentage
      }
      split.data.profile_filter.condition_groups[0].conditions[0].percentage =
        percent
      const answer = path.startsWith('/api/flow-actions')
        ? {
            data: {
              type: 'flow-action',
              id: 'gros-split',
              attributes: { definition: split }
            }
          }
        : {
            data: {
              type: 'flow',
              id: 'Flw1',
              attributes: { name: 'x', status: 'live', definition }
            }
          }
      return { status: 200, headers: {}, body: JSON.stringify(answer) }
    }
    vi.stubEnv('KLAVIYO_WRITE_LOCK', options.locked ? 'locked' : 'unlocked')
    return {
      sent,
      client: klaviyoClient(`pk_${'0'.repeat(34)}`, { transport })
    }
  }
  afterEach(() => vi.unstubAllEnvs())
  it('changes only the share of the split, and reads it back', async () => {
    const { client, sent } = account()
    expect(await keepSide(client, 'Flw1', 'b')).toEqual({ state: 'kept' })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      method: 'PATCH',
      body: {
        data: {
          id: 'gros-split',
          attributes: {
            definition: {
              type: 'conditional-split',
              links: {
                next_if_true: 'gros-wait-1',
                next_if_false: 'gros-b-wait-1'
              },
              data: {
                profile_filter: {
                  condition_groups: [
                    { conditions: [{ type: 'profile-sample', percentage: 0 }] }
                  ]
                }
              }
            }
          }
        }
      }
    })
    // Again: already so, nothing is written.
    expect(await keepSide(client, 'Flw1', 'b')).toEqual({ state: 'kept' })
    expect(sent).toHaveLength(1)
  })
  it('never says it is done when Klaviyo shows the old share', async () => {
    const { client } = account({ ignores: true })
    expect((await keepSide(client, 'Flw1', 'a')).state).toBe('unsure')
  })
  it('writes nothing while the write lock is on', async () => {
    const { client, sent } = account({ locked: true })
    expect((await keepSide(client, 'Flw1', 'a')).state).toBe('refused')
    expect(sent).toHaveLength(0)
  })
})

describe('the best thing to test', () => {
  const codes = [
    { code: 'BACK15', percent: 15, expiresAt: null },
    { code: 'BACK10', percent: 10, expiresAt: null },
    { code: 'BIG25', percent: 25, expiresAt: null }
  ]
  const flow = {
    id: flowId,
    name: 'Win back',
    emails: [letter(html('Come back for 15% off. BACK15'))]
  }
  const choice = choiceOf(flow, codes)
  it('offers only tests that can be made, the biggest difference first', () => {
    expect(choice.offers.map((o) => o.to.code)).toEqual(['BIG25', 'BACK10'])
    expect(choiceOf(flow, codes.slice(0, 1)).noOffer).toMatch(/second code/)
    expect(
      choiceOf({ ...flow, emails: [letter(html('Hello'))] }, codes).noOffer
    ).toMatch(/no discount code/)
    expect(choiceOf(flow, null).noOffer).toMatch(/could not read/)
  })
  const { input, meant } = optionsFor([choice], [])
  const idea = (option: string, subject: string | null = null) => ({
    option,
    why: 'It shows whether less discount sells as well.',
    subject,
    preview: subject === null ? null : ''
  })
  it('drops what the AI made up', () => {
    expect(input.options.map((o) => o.kind)).toEqual([
      'offer',
      'offer',
      'subject'
    ])
    const of = (...ideas: ReturnType<typeof idea>[]) =>
      ideasFrom({ ideas }, meant, [choice])
    expect(of(idea('9'))).toEqual([])
    expect(of(idea('3', 'Take 30% off today'))).toEqual([])
    expect(of(idea('3', 'Free gift over $50'))).toEqual([])
    expect(of(idea('3', 'Here is 5% off'))).toEqual([])
    expect(of(idea('3', 'Hi {{ first_name }}'))).toEqual([])
    // One test for each flow.
    expect(of(idea('2'), idea('3', 'Did you forget us?'))).toHaveLength(1)
    const [kept] = of(idea('2'))
    expect(kept).toMatchObject({
      kind: 'offer',
      change: { to: { code: 'BACK10' } }
    })
    expect(openIdeas([kept!], [choice])).toMatchObject([
      { flowName: 'Win back', sides: ['15% off (BACK15)', '10% off (BACK10)'] }
    ])
    // The code is gone, or the flow has its test: no longer offered.
    expect(openIdeas([kept!], [choiceOf(flow, codes.slice(0, 1))])).toEqual([])
    expect(openIdeas([kept!], [])).toEqual([])
  })
})

describe('tests GROS had already', () => {
  it('shows a popup test, and a winner only when it won', () => {
    const done = {
      area: 'headline',
      summary: 'Shorter headline',
      lift: 0.1,
      endedAt: '2026-12-01T00:00:00Z',
      viewsA: 600,
      signupsA: 30,
      viewsB: 610,
      signupsB: 60
    }
    const lines = popupLines(
      { id: 'p1', name: 'Welcome' },
      {
        running: {
          area: 'button',
          summary: 'New button',
          startedAt: '2026-12-20T00:00:00Z',
          viewsA: 40,
          viewsB: 45
        },
        history: [
          {
            ...done,
            status: 'won',
            reason: 'The new version got more sign-ups.'
          },
          {
            ...done,
            status: 'lost',
            reason:
              'No clear difference after four weeks, so GROS kept your current version.'
          },
          { ...done, status: 'stopped', reason: 'Stopped' }
        ],
        lifts: []
      }
    )
    expect(lines.map((l) => [l.status, l.winner])).toEqual([
      ['running', null],
      ['answer', 'b'],
      ['answer', null],
      ['ended', null]
    ])
    expect(lines[0]).toMatchObject({
      words: '40 of 500 people per version',
      sides: [{ goals: null }, { goals: null }]
    })
  })
  const n = (recipients: number, clicks: number) => ({
    recipients,
    clicks,
    opens: 0,
    orders: null,
    revenue: null,
    openRate: null,
    clickRate: clicks / recipients
  })
  const line = (a: [number, number], b: [number, number], verdict = 'b') =>
    ({
      buildId: 'b1',
      subject: 'Hello',
      sentAt: '2026-12-01T10:00:00Z',
      final: true,
      sample: false,
      ab: { a: n(...a), b: n(...b), verdict }
    }) as unknown as ResultLine
  it('shows a campaign’s test, and luck is no winner', () => {
    expect(campaignLine(line([2000, 40], [2000, 90]))).toMatchObject({
      winner: 'b',
      status: 'answer',
      href: '/plan?month=2026-12'
    })
    expect(campaignLine(line([200, 16], [200, 20]))).toMatchObject({
      winner: null,
      words: 'No clear difference.'
    })
    expect(campaignLine(line([20, 1], [20, 9], 'too_early'))).toMatchObject({
      winner: null,
      status: 'ended'
    })
    expect(campaignLine({ ...line([9, 1], [9, 1]), ab: null })).toBeNull()
    expect(
      campaignLine({ ...line([2000, 40], [2000, 90]), sample: true })
    ).toBeNull()
  })
})
