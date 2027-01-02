import { describe, expect, it } from 'vitest'
import type { CampaignCard } from '@/features/campaign-workspace/contracts'
import type { HistorySnapshot } from '@/features/onboarding/history/facts'
import type { AutopilotItem, Planned } from './contracts'
import { notFinalYet, waitingDrafts } from './drafts'
import {
  autopilotPlanner,
  checkPlan,
  fitsWeek,
  ideasPlan,
  placePlan,
  takenBack,
  withoutTaken,
  type PlanAnswer,
  type PlanInput
} from './plan'
import { studyOf, studyWords } from './study'
import { processSteps } from './process'
import {
  autopilotContext,
  autopilotView,
  overdue,
  type PlanRun,
  type UpcomingView
} from './view'

const today = '2027-03-01'
const keepId = '00000000-0000-4000-8000-00000000000a'
const input = (more: Partial<PlanInput> = {}): PlanInput => ({
  today,
  timezone: 'UTC',
  study: null,
  weekly: 3,
  sendTime: '10:00',
  freeDays: Array.from(
    { length: 14 },
    (_, i) => `2027-03-${String(i + 3).padStart(2, '0')}`
  ),
  taken: [],
  offerDays: [],
  products: [
    { id: 'p1', title: 'Cedar Candle' },
    { id: 'p2', title: 'Linen Spray' }
  ],
  offers: [
    { code: 'SPRING10', percent: 10, expiresAt: '2027-03-12T00:00:00Z' }
  ],
  audiences: [
    { id: 'e90', label: 'Engaged 90 days' },
    { id: 'vip', label: 'Best customers' }
  ],
  audience: 'e90',
  dates: [],
  pastDates: [],
  refused: [],
  angles: [],
  recent: [],
  keeps: [],
  left: [],
  ideas: [],
  strategies: [{ key: 'launch', name: 'Launch', when: 'A new product' }],
  designs: true,
  ...more
})
type Campaign = PlanAnswer['campaigns'][number]
const campaign = (more: Partial<Campaign> = {}): Campaign => ({
  title: 'Meet the candle',
  brief: 'Show the candle and how it is poured by hand.',
  date: '2027-03-05',
  format: 'design',
  product_ids: ['p1'],
  offer: null,
  audience: null,
  design_words: ['candle'],
  why: 'It is your best seller.',
  strategy: null,
  keep: null,
  ...more
})
const plan = (campaigns: Campaign[], more?: Partial<PlanInput>) =>
  checkPlan({ campaigns }, input(more))

describe('the plan nobody reads before it runs', () => {
  it('keeps a good campaign, for the engaged people and at the usual time', () => {
    expect(plan([campaign()])).toEqual([
      expect.objectContaining({
        date: '2027-03-05',
        time: '10:00',
        audience: 'e90',
        format: 'design',
        offer: null
      })
    ])
  })
  it('drops a taken day, a closed day and a second email on one day', () => {
    expect(
      plan(
        [
          campaign({ date: '2027-03-04' }),
          campaign({ date: '2027-03-25' }),
          campaign(),
          campaign({ title: 'Another one' })
        ],
        { taken: ['2027-03-04'] }
      ).map((c) => c.title)
    ).toEqual(['Meet the candle'])
  })
  it('never goes over the weekly number in any seven days', () => {
    const made = plan(
      Array.from({ length: 14 }, (_, i) =>
        campaign({ date: `2027-03-${String(i + 3).padStart(2, '0')}` })
      ),
      { taken: ['2027-03-01'] }
    ).map((c) => c.date)
    for (const from of made)
      expect(
        [...made, '2027-03-01'].filter(
          (d) => d >= from && Date.parse(d) - Date.parse(from) < 7 * 86_400_000
        ).length
      ).toBeLessThanOrEqual(3)
    expect(fitsWeek('2027-03-05', ['2027-03-04', '2027-03-09'], 2)).toBe(false)
  })
  it('drops an unknown or sold-out product', () => {
    expect(plan([campaign({ product_ids: ['gone'] })])).toEqual([])
  })
  it('uses only real codes, before they end, once in seven days', () => {
    const made = plan([
      campaign({ date: '2027-03-04', offer: 'spring10' }),
      campaign({ date: '2027-03-06', offer: 'SPRING10' }),
      campaign({ date: '2027-03-08', offer: 'FAKE50' }),
      campaign({ date: '2027-03-14', offer: 'SPRING10' })
    ])
    expect(made.map((c) => [c.date, c.offer])).toEqual([
      ['2027-03-04', 'SPRING10']
    ])
  })
  it('drops words that promise a discount without a code', () => {
    expect(plan([campaign({ brief: 'Everything is 20% off today.' })])).toEqual(
      []
    )
  })
  it('makes a text email when no design is possible in time', () => {
    expect(plan([campaign({ date: '2027-03-03' })])[0]!.format).toBe('text')
    expect(plan([campaign()], { designs: false })[0]!.format).toBe('text')
  })
  it('never writes an unknown strategy or segment', () => {
    const [made] = plan([campaign({ strategy: 'made-up', audience: 'all' })])
    expect(made).toMatchObject({ strategy: null, audience: 'e90' })
    expect(
      plan([campaign({ strategy: 'launch', audience: 'vip' })])[0]
    ).toMatchObject({
      strategy: { key: 'launch', name: 'Launch' },
      audience: 'vip'
    })
  })
  it('always plans the drafts the owner keeps, before its own ideas', () => {
    const keeps = [
      {
        id: keepId,
        title: 'Linen Spray is back',
        subject: null,
        text: null,
        date: '2027-03-05',
        productIds: [],
        wish: 'Say it smells of rain'
      }
    ]
    // The planner's own idea loses that day.
    const made = plan([campaign()], { keeps, weekly: 1 })
    expect(made).toHaveLength(1)
    const kept = made.find((c) => c.keep === keepId)!
    expect(kept).toMatchObject({ date: '2027-03-05', productIds: ['p2'] })
    expect(kept.brief).toContain('Say it smells of rain')
  })
  it('never brings back what he stopped, or the same product so soon', () => {
    const refused = [
      { title: 'Meet our candle', date: '2027-03-04', productIds: ['p1'] }
    ]
    expect(plan([campaign()], { refused })).toEqual([])
    const more = { title: 'Winter evenings', date: '2027-03-09' }
    // A store with two products still gets another email about one of them.
    expect(plan([campaign(more)], { refused })).toHaveLength(1)
    const products = Array.from({ length: 6 }, (_, i) => ({
      id: `p${i + 1}`,
      title: `Thing ${i + 1}`
    }))
    expect(plan([campaign(more)], { refused, products })).toEqual([])
  })
  it('asks the owner about a kept draft it cannot place honestly', () => {
    const keep = (more: object) => ({
      id: keepId,
      title: 'Rose Candle is back',
      subject: null,
      text: null,
      date: '2027-03-05',
      productIds: [] as string[],
      wish: null,
      ...more
    })
    const place = (more: object, given: Partial<PlanInput> = {}) =>
      placePlan({ campaigns: [] }, input({ keeps: [keep(more)], ...given }))
    // Sold out: never written about with another product.
    expect(place({})).toEqual({
      items: [],
      held: [{ id: keepId, reason: expect.stringContaining('product') }]
    })
    expect(place({ wish: 'Make it about the Linen Spray' }).items).toHaveLength(
      1
    )
    expect(place({ productIds: ['p2'] }).items[0]!.productIds).toEqual(['p2'])
    expect(place({ productIds: ['gone'] }).held).toHaveLength(1)
    const event = { title: 'Linen Spray for Mother’s Day', date: '2027-02-28' }
    const day = [{ name: "Mother's Day", date: '2027-03-01' }]
    expect(place(event, { pastDates: day }).held[0]!.reason).toContain('over')
    expect(place({ title: 'Linen Spray 20% off' }).held[0]!.reason).toContain(
      'discount'
    )
    expect(place({ title: '100% linen: Linen Spray' }).items).toHaveLength(1)
  })
  it('never cuts what he asked for', () => {
    const wish = `${'Please keep it calm. '.repeat(17)}Do not name the price`
    const [made] = placePlan(
      { campaigns: [] },
      input({
        keeps: [
          {
            id: keepId,
            title: 'Linen Spray',
            subject: null,
            text: 'x '.repeat(400),
            date: null,
            productIds: [],
            wish
          }
        ]
      })
    ).items
    expect(made!.brief).toContain('Do not name the price')
  })
  it('works without AI from the ideas the store has', () => {
    expect(ideasPlan(input())).toEqual({ campaigns: [] })
  })
  it('gives the admin’s words to every call, outside the editable base', () => {
    const agent = autopilotPlanner('Coffee stores: plan by roast day.')
    expect(agent.instructionContext).toContain('roast day')
    expect(agent.instructions).toBe(autopilotPlanner().instructions)
    expect(JSON.parse(agent.task(input())).free_days).toHaveLength(14)
  })
})

const card = (more: Partial<CampaignCard> = {}): CampaignCard => ({
  id: 'c1',
  title: 'Spring drop',
  channel: 'email_design',
  state: 'ready',
  date: '2027-03-10',
  time: '10:00',
  subject: 'Spring is here',
  html: '<p>Hi</p>',
  text: null,
  href: '/plan/email/c1',
  ...more
})
const item = (more: Partial<AutopilotItem> = {}): AutopilotItem => ({
  id: keepId,
  source: 'draft',
  answer: 'final',
  state: 'open',
  card_id: 'c1',
  title: 'Spring drop',
  wish: null,
  day: null,
  plan: null,
  tries: 0,
  error: null,
  ...more
})

describe('the drafts GROS asks about', () => {
  it('asks about drafts only, the next day first, and each once', () => {
    const cards = [
      card({ id: 'past', date: '2027-02-01' }),
      card({ id: 'none', date: null }),
      card({ id: 'late', date: '2027-03-20' }),
      card({ id: 'soon', date: '2027-03-04' }),
      card({ id: 'answered' }),
      card({ id: 'sent', state: 'sent' }),
      card({ id: 'out', state: 'scheduled' }),
      card({ id: 'making', state: 'working' }),
      card({ id: 'sms', channel: 'sms', state: 'draft' })
    ]
    expect(
      waitingDrafts(cards, [{ card_id: 'answered' }], today).map((c) => c.id)
    ).toEqual(['soon', 'late', 'none', 'past'])
  })
  it('says why a draft cannot be final', () => {
    expect(notFinalYet(card(), today)).toBeNull()
    expect(notFinalYet(card({ date: today }), today)).toContain('day')
    expect(notFinalYet(card({ html: null }), today)).toContain('not finished')
    expect(notFinalYet(card({ klaviyoStatus: 'draft' }), today)).toContain(
      'Klaviyo'
    )
    expect(
      notFinalYet(
        card({ href: '/campaign-design/x', referenceCampaign: 'x' }),
        today
      )
    ).toContain('audience')
  })
})

describe('what the chat shows', () => {
  const planned: Planned = {
    title: 'Candle care',
    brief: 'How to burn it well.',
    date: '2027-03-06',
    time: '10:00',
    format: 'text',
    productIds: ['p1'],
    offer: null,
    audience: 'e90',
    words: [],
    why: 'Buyers ask about it.',
    strategy: null,
    keep: null
  }
  const show = (cards: CampaignCard[], items: AutopilotItem[]) =>
    autopilotView({
      state: 'running',
      study: null,
      problem: null,
      cards,
      items,
      today,
      sendingOff: false
    })
  it('lists what goes out, with the reason and a way to stop it', () => {
    const view = show(
      [card(), card({ id: 'k', state: 'scheduled', date: '2027-03-03' })],
      [
        item(),
        item({
          id: 'i2',
          source: 'autopilot',
          answer: 'planned',
          card_id: null,
          title: 'Candle care',
          day: planned.date,
          plan: planned
        })
      ]
    )
    expect(view.upcoming.map((u) => [u.date, u.status, u.stop])).toEqual([
      ['2027-03-03', 'Scheduled', null],
      ['2027-03-06', 'Planned', { item: 'i2' }],
      ['2027-03-10', 'Ready, waiting for its last check', { card: 'c1' }]
    ])
    expect(view.busy).toBe(true)
    expect(autopilotContext(view)).toContain('Candle care')
  })
  it('keeps the draft he reads on the screen until he answers', () => {
    const cards = [card({ id: 'new', date: '2027-03-04' }), card()]
    const view = autopilotView({
      state: 'reviewing',
      study: null,
      problem: null,
      cards,
      items: [],
      today,
      sendingOff: false,
      versions: { c1: 'v1' },
      current: 'c1'
    })
    expect(view.draft).toMatchObject({ id: 'c1', version: 'v1' })
  })
  it('does not list a draft nobody called final', () => {
    const view = show([card()], [])
    expect(view.upcoming).toEqual([])
    expect(view.draft?.id).toBe('c1')
    expect(show([card()], [item({ answer: 'gros' })]).upcoming).toEqual([])
  })
})

describe('a campaign that stopped', () => {
  it('names the saved reason, and never only says that it needs him', () => {
    const failed = (more: Partial<CampaignCard>) => {
      const one = card({
        id: 'c9',
        state: 'failed',
        date: '2027-03-05',
        ...more
      })
      return (reasons?: Record<string, string>) =>
        autopilotView({
          state: 'running',
          study: null,
          problem: null,
          cards: [one],
          items: [item({ answer: 'final', card_id: 'c9' })],
          today,
          sendingOff: false,
          reasons
        }).upcoming[0]
    }
    const long =
      'New Year kitchen: Keep it simple for the new year and show the Bread Bag in use.'
    expect(
      failed({ setupTitle: long })({ c9: 'Its words did not pass the checks.' })
    ).toMatchObject({
      title: 'New Year kitchen',
      problem: 'Its words did not pass the checks.'
    })
    expect(failed({ statusLabel: 'Needs review' })()?.problem).toContain(
      'The last check'
    )
  })
})

describe('an email that failed', () => {
  const one = (remaking: ReadonlySet<string>) =>
    autopilotView({
      state: 'running',
      study: null,
      problem: null,
      cards: [card({ id: 'c9', state: 'failed', date: '2027-03-05' })],
      items: [item({ answer: 'final', card_id: 'c9' })],
      today,
      sendingOff: false,
      remaking
    })
  it('is made again before he hears about it', () => {
    const again = one(new Set(['c9']))
    expect(again.upcoming[0]).toMatchObject({
      problem: null,
      status: 'Being made again'
    })
    expect(again.busy).toBe(true)
    expect(one(new Set()).upcoming[0]!.problem).toContain('could not be made')
  })
})

describe('the five steps', () => {
  const row = (more: Partial<UpcomingView> = {}): UpcomingView => ({
    key: 'u',
    title: 'u',
    date: '2027-03-05',
    time: '17:00',
    format: 'Design',
    status: '',
    why: null,
    problem: null,
    href: null,
    stop: null,
    ...more
  })
  const steps = (more: Partial<Parameters<typeof processSteps>[0]> = {}) =>
    processSteps({
      state: 'running',
      read: 4,
      problem: null,
      planned: true,
      again: null,
      upcoming: [],
      sendingOff: false,
      ...more
    })
  const states = (x: ReturnType<typeof steps>) => x.map((s) => s.state)
  it('go on one after the other', () => {
    expect(states(steps({ state: 'studying', planned: false }))).toEqual([
      'now',
      'next',
      'next',
      'next',
      'next'
    ])
    expect(states(steps({ state: 'reviewing', planned: false }))).toEqual([
      'done',
      'next',
      'next',
      'next',
      'next'
    ])
    expect(states(steps({ planned: false }))).toEqual([
      'done',
      'now',
      'next',
      'next',
      'next'
    ])
    const made = steps({ upcoming: [row({ ready: true }), row()] })
    expect(states(made)).toEqual(['done', 'done', 'done', 'now', 'now'])
    expect(made.map((s) => s.note)).toEqual([
      '4 read',
      null,
      '2 campaigns',
      '1 of 2 ready',
      'Fri, Mar 5 at 17:00'
    ])
  })
  it('stop where something is missing, with the way to put it right', () => {
    const claude = steps({
      problem:
        'I cannot make emails yet: connect your Claude, or switch the writer on.',
      planned: false
    })
    expect(claude[1]).toMatchObject({
      state: 'stop',
      fix: { href: '/settings/claude' }
    })
    expect(steps({ problem: 'I could not finish my plan.' })[2]!.state).toBe(
      'stop'
    )
    expect(steps({ sendingOff: true })[4]).toMatchObject({
      state: 'stop',
      note: 'Switched off for now'
    })
    expect(steps({ again: 'Tuesday at 6:00 AM' })[2]!.note).toBe(
      'No campaign yet. I look again Tuesday at 6:00 AM'
    )
  })
})

describe('where the plan stands', () => {
  const now = Date.parse('2027-03-01T12:00:00Z')
  const run = (more: Partial<PlanRun> = {}): PlanRun => ({
    plannedAt: '2027-03-01T10:00:00Z',
    nextAt: '2027-03-01T12:30:00Z',
    working: false,
    timezone: 'UTC',
    now,
    ...more
  })
  const shown = (at: PlanRun, problem: string | null = null) =>
    autopilotView({
      state: 'running',
      study: null,
      problem,
      cards: [],
      items: [],
      today,
      sendingOff: false,
      run: at
    })
  it('says it plans only while it plans, and otherwise when it looks again', () => {
    expect(shown(run({ plannedAt: null }))).toMatchObject({
      busy: true,
      status: expect.stringContaining('I am planning')
    })
    expect(shown(run())).toMatchObject({
      busy: false,
      status: expect.stringContaining('I look again on Tuesday')
    })
  })
  it('knows a late visit, and says when a problem is tried again', () => {
    expect(overdue(run())).toBe(false)
    expect(overdue(run({ nextAt: '2027-03-01T11:00:00Z' }))).toBe(true)
    expect(
      overdue(run({ nextAt: '2027-03-01T11:00:00Z', working: true }))
    ).toBe(false)
    expect(shown(run(), 'Connect your Claude.').problem).toContain(
      'I try again on Monday'
    )
  })
})

describe('the study of past campaigns', () => {
  const email = (n: number, more: object = {}) => ({
    subject: `Email ${n}`,
    sentAt: `2027-02-${String(n).padStart(2, '0')}T10:00:00Z`,
    strategy: null,
    recipients: 5000,
    revenuePerRecipient: n / 10,
    clickRate: n / 100,
    offer: false,
    collecting: false,
    ...more
  })
  const history = (sent: object[]) =>
    ({
      sent,
      scheduled: [],
      timezone: 'UTC',
      currency: 'USD',
      sendsPerWeek: 2,
      usualSendTime: '10:00'
    }) as unknown as HistorySnapshot
  it('names the best email and says nothing it cannot know', () => {
    const facts = studyOf(history([email(1), email(2), email(3)]))
    expect(facts.best[0]!.subject).toBe('Email 3')
    expect(facts.offers).toBeNull()
    expect(facts.bestDay).toBeNull()
    expect(studyWords(facts).join(' ')).toContain('Email 3')
  })
  it('compares offers only with enough of both', () => {
    const facts = studyOf(
      history([
        ...[1, 2, 3].map((n) => email(n)),
        ...[10, 11, 12].map((n) => email(n, { offer: true }))
      ])
    )
    expect(facts.offers).toMatchObject({ share: 0.5 })
    expect(studyWords(facts).join(' ')).toContain('with an offer earn more')
  })
  it('starts from the brand when nothing was sent', () => {
    expect(studyWords(studyOf(history([])))).toHaveLength(1)
  })
})

describe('the plan after a change by hand', () => {
  const coming = (id: string, date: string, reusable = true) => ({
    id,
    title: id,
    date,
    productIds: ['p1'],
    offer: false,
    why: '',
    reusable
  })
  it('takes back only its own, three at most', () => {
    const x = input({
      coming: ['a', 'b', 'c', 'd'].map((id, i) => coming(id, `2027-03-1${i}`))
    })
    const drops = takenBack(
      {
        campaigns: [],
        take_back: ['his', 'a', 'b', 'c', 'd'].map((id) => ({ id, why: '' }))
      },
      x
    )
    expect(drops.map((d) => d.item)).toEqual(['a', 'b', 'c'])
    expect(drops[0]!.reason).toBe('It no longer fits')
  })
  it('may use that day again, unless another email is on it', () => {
    const x = input({
      freeDays: ['2027-03-05'],
      taken: ['2027-03-08', '2027-03-09'],
      coming: [coming('a', '2027-03-08'), coming('b', '2027-03-09', false)]
    })
    const next = withoutTaken(x, [
      { item: 'a', reason: '' },
      { item: 'b', reason: '' }
    ])
    expect(next.freeDays).toEqual(['2027-03-05', '2027-03-08'])
    expect(next.taken).toEqual(['2027-03-09'])
  })
  it('is told to the owner for two days', () => {
    const at = '2027-03-01T10:00:00Z'
    const shown = (now: string) =>
      autopilotView({
        state: 'running',
        study: null,
        problem: null,
        cards: [],
        items: [],
        today,
        sendingOff: false,
        relook: {
          at,
          changes: [
            { kind: 'moved', title: 'Sale', day: today, from: '2027-03-04' }
          ],
          out: []
        },
        run: {
          plannedAt: at,
          nextAt: null,
          working: false,
          timezone: 'UTC',
          now: Date.parse(now)
        }
      })
    const view = shown('2027-03-02T10:00:00Z')
    expect(view.relook?.changes).toHaveLength(1)
    expect(autopilotContext(view)).toContain('kept your plan')
    expect(shown('2027-03-04T10:00:00Z').relook).toBeNull()
  })
})
