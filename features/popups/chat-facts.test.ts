import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  stats: vi.fn(),
  answers: vi.fn(),
  tests: vi.fn(),
  alerts: vi.fn(),
  client: vi.fn(),
  form: vi.fn()
}))
vi.mock('./data', () => ({
  readPopupStats: m.stats,
  readPopupAnswers: m.answers,
  readPopupTests: m.tests,
  readPopupAlerts: m.alerts
}))
vi.mock('./lists', () => ({ liveKlaviyoClient: m.client }))
vi.mock('./form-stats', () => ({
  readFormStats: m.form,
  keptFormStats: (
    _tenant: string,
    ids: string[],
    read: (ids: string[]) => unknown
  ) => read(ids)
}))
import { popupFacts } from './chat-facts'
import type { BrandPopup } from './data'

const db = {} as never
const popup = (over: Partial<BrandPopup> = {}) =>
  ({
    id: 'p1',
    status: 'published',
    revision: 3,
    publishedRevision: 3,
    installedSeenAt: '2026-12-01T10:00:00Z',
    klaviyo: { formId: null, state: 'none', note: null, syncedAt: null },
    ...over
  }) as BrandPopup
const inKlaviyo = {
  klaviyo: { formId: 'Form1', state: 'live', note: null, syncedAt: null }
} as Partial<BrandPopup>
const counts = (views: number, submissions: number, held = 0, failed = 0) => ({
  views,
  submissions,
  held,
  failed,
  requested: 0
})

beforeEach(() => {
  vi.resetAllMocks()
  m.stats.mockResolvedValue(counts(1240, 31))
  m.answers.mockResolvedValue([])
  m.tests.mockResolvedValue(new Map())
  m.alerts.mockResolvedValue([])
  m.client.mockResolvedValue({ client: {} })
  m.form.mockResolvedValue(new Map())
})

describe('what the popup chat knows (GROS-SMART-006)', () => {
  it('gives the state and the results with their period', async () => {
    expect(await popupFacts(db, 't1', popup())).toEqual({
      state: 'Live: your store shows it',
      seen_on_store_since: '2026-12-01',
      results: {
        period: 'all time, with every earlier version of this popup',
        saw_it: 1240,
        new_emails: 31,
        sign_up_rate: '2.5%'
      },
      // Read, and there is none: he may be told so.
      needs_attention: 'nothing',
      what_they_answered: 'no answers yet',
      tests: 'none so far'
    })
    // A failed read must throw here, or it would be told as none.
    expect(m.answers.mock.calls[0]![3]).toBe(true)
    expect(m.tests.mock.calls[0]![2]).toBe(true)
    expect(m.alerts.mock.calls[0]![3]).toBe(true)
    for (const read of [m.stats, m.answers, m.tests, m.alerts])
      expect(read.mock.calls[0]!.slice(0, 2)).toEqual([db, 't1'])
    expect(m.answers.mock.calls[0]![2]).toBe('p1')
    expect(m.alerts.mock.calls[0]![2]).toBe('p1')
  })

  it('takes the numbers of Klaviyo for a popup that lives there', async () => {
    m.form.mockResolvedValue(
      new Map([['Form1', { views: 400, submissions: 20 }]])
    )
    m.stats.mockResolvedValue(counts(0, 0, 2, 1))
    const facts = await popupFacts(db, 't1', popup(inKlaviyo))
    expect(facts).not.toHaveProperty('seen_on_store_since')
    expect(facts.results).toEqual({
      period: 'last 30 days',
      saw_it: 400,
      new_emails: 20,
      sign_up_rate: '5%',
      emails_not_in_klaviyo_yet_all_time: 3
    })
  })

  it('says unknown, never zero, when the numbers do not come', async () => {
    m.stats.mockResolvedValue(counts(0, 0))
    expect((await popupFacts(db, 't1', popup(inKlaviyo))).results).toContain(
      'unknown, not zero'
    )
    m.stats.mockResolvedValue(null)
    expect((await popupFacts(db, 't1', popup())).results).toContain(
      'unknown, not zero'
    )
    for (const read of [m.stats, m.answers, m.tests, m.alerts])
      read.mockRejectedValue(new Error('down'))
    expect(await popupFacts(db, 't1', popup())).toEqual({
      state: 'Live: your store shows it',
      seen_on_store_since: '2026-12-01',
      results: expect.stringContaining('unknown, not zero'),
      needs_attention: expect.stringContaining('unknown, not zero'),
      what_they_answered: expect.stringContaining('unknown, not zero'),
      tests: expect.stringContaining('unknown, not zero')
    })
  })

  it('does not keep the owner waiting for a slow answer', async () => {
    vi.useFakeTimers()
    try {
      m.stats.mockReturnValue(new Promise(() => {}))
      m.alerts.mockResolvedValue([{ message: 'Look here.' }])
      const facts = popupFacts(db, 't1', popup())
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await facts).toMatchObject({
        results: expect.stringContaining('unknown'),
        needs_attention: ['Look here.']
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('never calls 30 empty days in Klaviyo "none yet"', async () => {
    m.form.mockResolvedValue(new Map([['Form1', { views: 0, submissions: 0 }]]))
    m.stats.mockResolvedValue(counts(0, 0))
    expect((await popupFacts(db, 't1', popup(inKlaviyo))).results).toBe(
      'nothing counted in the last 30 days'
    )
  })

  it('tells few visitors, no visitors and a draft apart', async () => {
    m.stats.mockResolvedValue(counts(12, 0))
    expect((await popupFacts(db, 't1', popup())).results).toMatchObject({
      saw_it: 12,
      new_emails: 0,
      sign_up_rate: '0%',
      too_few_visitors_to_judge: true
    })
    // A lost view count gives no rate above 100%.
    m.stats.mockResolvedValue(counts(3, 9))
    expect((await popupFacts(db, 't1', popup())).results).not.toHaveProperty(
      'sign_up_rate'
    )
    m.stats.mockResolvedValue(counts(0, 0))
    expect(
      await popupFacts(db, 't1', popup({ installedSeenAt: null }))
    ).toMatchObject({
      seen_on_store_since: 'not yet',
      results: 'no visitor counted yet'
    })
    const draft = await popupFacts(
      db,
      't1',
      popup({ status: 'draft', publishedRevision: null })
    )
    expect(draft).toMatchObject({
      state: 'Draft: not on your website',
      results: 'none yet: it was never on the store'
    })
  })

  it('gives the answers, the tests and what needs him', async () => {
    m.answers.mockResolvedValue([
      {
        question: 'What are you here for?',
        answers: [
          { answer: 'A gift', count: 30 },
          { answer: 'For me', count: 10 },
          { answer: 'Just looking', count: 0 }
        ]
      }
    ])
    m.alerts.mockResolvedValue([
      { popupId: 'p1', kind: 'welcome_off', message: 'Your email is off.' }
    ])
    m.tests.mockResolvedValue(
      new Map([
        ['other', { running: null, history: [], lifts: [0.9] }],
        [
          'p1',
          {
            running: {
              area: 'photo',
              summary: 'Another photo',
              startedAt: '2026-12-20T00:00:00Z',
              viewsA: 90,
              viewsB: 88
            },
            history: [
              {
                area: 'headline',
                status: 'won',
                summary: 'Shorter headline',
                lift: 0.12,
                reason: '',
                endedAt: '2026-12-18T00:00:00Z',
                viewsA: 600,
                signupsA: 12,
                viewsB: 610,
                signupsB: 20
              }
            ],
            lifts: [0.12]
          }
        ]
      ])
    )
    expect(await popupFacts(db, 't1', popup())).toMatchObject({
      needs_attention: ['Your email is off.'],
      what_they_answered: [
        {
          question: 'What are you here for?',
          people: 40,
          answers: [
            { answer: 'A gift', people: 30, share: '75%' },
            { answer: 'For me', people: 10, share: '25%' }
          ]
        }
      ],
      testing_now: {
        what: 'Photo',
        could_have_seen_the_old: 90,
        could_have_seen_the_new: 88
      },
      tested_before: [
        {
          what: 'Headline',
          result: 'the new one won and stays',
          old: '12 of 600 who could have seen it signed up',
          new: '20 of 610 who could have seen it signed up'
        }
      ],
      sign_ups_from_tests: '+12% since launch'
    })
  })
})
