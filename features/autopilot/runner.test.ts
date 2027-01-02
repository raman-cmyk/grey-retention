// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  history: vi.fn(),
  items: vi.fn(),
  cards: vi.fn(),
  gather: vi.fn(),
  agents: vi.fn(),
  agent: vi.fn(),
  prompts: vi.fn(),
  make: vi.fn(),
  look: vi.fn()
}))
vi.mock('./store', () => ({ autopilotRpc: () => m.rpc }))
vi.mock('./relook', () => ({ readLook: m.look }))
vi.mock('./make', () => ({ makeItem: m.make }))
vi.mock('./gather', () => ({
  NotReady: class NotReady extends Error {},
  readItems: m.items,
  upcomingCards: m.cards,
  gatherPlan: m.gather
}))
vi.mock('./study', () => ({ studyOf: () => ({ sent: 3 }) }))
vi.mock('@/features/agents/runtime', () => ({ runAgent: m.agent }))
vi.mock('@/features/onboarding/history/read', () => ({
  readKlaviyoHistory: m.history
}))
vi.mock('@/features/strategy/agents', () => ({ strategyAgentsFor: m.agents }))
vi.mock('@/features/autopilot-prompts/read', () => ({
  readAutopilotPrompts: m.prompts
}))
import { NotReady } from './gather'
import { runAutopilot } from './runner'
import type { AutopilotDb } from './store'

const id = '00000000-0000-4000-8000-000000000001'
const db = {} as AutopilotDb
const run = (more: object = {}) => ({
  tenant_id: id,
  actor_id: id,
  state: 'running',
  study: null,
  problem: null,
  attempts: 0,
  planned_at: null,
  lease_token: id,
  timezone: 'UTC',
  ...more
})
const plan = {
  today: '2027-03-01',
  freeDays: ['2027-03-05'],
  taken: [],
  offerDays: [],
  weekly: 3,
  sendTime: '10:00',
  products: [{ id: 'p1', title: 'Candle' }],
  offers: [],
  audiences: [{ id: 'e', label: 'Engaged' }],
  audience: 'e',
  keeps: [],
  refused: [],
  dates: [],
  pastDates: [],
  left: [],
  strategies: [],
  designs: false,
  ideas: [
    {
      title: 'Meet the candle',
      why: 'It sells best.',
      date: '2027-03-05',
      audience: 'e',
      offer: null,
      products: [{ id: 'p1' }],
      answers: { message: 'Show the candle.' }
    }
  ]
}
let queue: object[]
const saved = () =>
  m.rpc.mock.calls.filter(([n]) => n === 'save_autopilot_run').at(-1)?.[1]
    ?.patch
const visit = () => runAutopilot(db, { deadline: Date.now() + 280_000 })
beforeEach(() => {
  vi.clearAllMocks()
  queue = []
  m.rpc.mockImplementation(async (name: string) => ({
    data: name === 'claim_autopilot_run' ? (queue.shift() ?? null) : null,
    error: null
  }))
  m.history.mockResolvedValue({ live: true, history: {} })
  m.items.mockResolvedValue([])
  m.look.mockResolvedValue(null)
  m.cards.mockResolvedValue({ today: '2027-03-01', view: { cards: [] } })
  m.gather.mockImplementation(async () => ({
    input: { ...plan },
    industry: { key: 'home', words: 'Home' }
  }))
  m.agents.mockReturnValue(null)
  m.prompts.mockResolvedValue({
    text: '',
    version: 'v1',
    industry: { key: 'home', name: 'Home' },
    strategies: []
  })
})

describe('one visit of Autopilot', () => {
  it('asks about the drafts before it plans anything', async () => {
    queue = [run({ state: 'studying' })]
    m.cards.mockResolvedValue({
      today: '2027-03-01',
      view: {
        cards: [{ id: 'c', state: 'ready', channel: 'email_text', date: null }]
      }
    })
    await visit()
    expect(saved()).toMatchObject({ state: 'reviewing', study: { sent: 3 } })
    expect(m.gather).not.toHaveBeenCalled()
  })
  it('goes straight on when there is no draft', async () => {
    queue = [run({ state: 'studying' })]
    await visit()
    expect(saved()).toMatchObject({ state: 'running' })
  })
  it('waits for the past campaigns, but not for ever', async () => {
    m.history.mockResolvedValue(null)
    queue = [run({ state: 'studying' })]
    await visit()
    expect(saved()).toMatchObject({ attempts: 1 })
    expect(saved().state).toBeUndefined()
    queue = [run({ state: 'studying', attempts: 6 })]
    await visit()
    expect(saved()).toMatchObject({ state: 'running' })
  })
  it('plans from the store’s own ideas when the AI is off', async () => {
    queue = [run()]
    await visit()
    expect(m.rpc).toHaveBeenCalledWith(
      'plan_autopilot_items',
      expect.objectContaining({
        version: 'ideas',
        items: [expect.objectContaining({ title: 'Meet the candle' })]
      })
    )
  })
  it('tries the planner again before it falls back', async () => {
    m.agents.mockReturnValue({})
    m.agent.mockResolvedValue({ ok: false, code: 'timeout' })
    queue = [run()]
    expect(await visit()).toEqual({ visited: 1, failed: 1 })
    expect(m.rpc.mock.calls.some(([n]) => n === 'plan_autopilot_items')).toBe(
      false
    )
    queue = [run({ attempts: 3 })]
    await visit()
    expect(m.rpc.mock.calls.some(([n]) => n === 'plan_autopilot_items')).toBe(
      true
    )
  })
  it('does not plan again on the same day, and makes what is open', async () => {
    const open = { id, answer: 'planned', state: 'open', day: '2027-03-05' }
    m.items.mockResolvedValue([
      open,
      { id: 'k', answer: 'keep', state: 'open' }
    ])
    queue = [run({ planned_at: new Date().toISOString() })]
    await visit()
    expect(m.gather).not.toHaveBeenCalled()
    expect(m.make).toHaveBeenCalledTimes(1)
    expect(m.make.mock.calls[0]![2]).toBe(open)
  })
  it('makes failed emails again, and goes on when it may not', async () => {
    const calls = m.rpc.getMockImplementation()!
    m.rpc.mockImplementation(async (name: string) =>
      name === 'remake_autopilot_emails'
        ? { data: null, error: { code: 'PT409' } }
        : calls(name)
    )
    queue = [run({ planned_at: new Date().toISOString() })]
    expect(await visit()).toEqual({ visited: 1, failed: 0 })
    const { codes } = m.rpc.mock.calls.find(
      ([n]) => n === 'remake_autopilot_emails'
    )![1]
    expect(codes).toContain('copy_failed')
    expect(codes).not.toContain('day_passed')
    expect(codes).not.toContain('klaviyo_auth')
  })
  it('tells the owner what is missing', async () => {
    m.gather.mockRejectedValue(new NotReady('No product in stock.'))
    queue = [run()]
    await visit()
    expect(saved()).toMatchObject({
      problem: 'No product in stock.',
      attempts: 1
    })
  })

  describe('after the owner changed something by hand', () => {
    const own = '00000000-0000-4000-8000-0000000000aa'
    const entry = (more: object) => ({
      key: 'x',
      ids: ['x'],
      title: 'His sale',
      day: '2027-03-09',
      time: '10:00',
      claims: true,
      sent: false,
      quiet: false,
      own: null,
      his: true,
      offer: false,
      edit: null,
      ...more
    })
    const hands = (more: object = {}) => ({
      today: '2027-03-01',
      look: {
        run: 'r',
        until: '2027-04-30',
        entries: [
          entry({}),
          entry({ key: own, ids: [own], title: 'Mine', own, his: false })
        ]
      },
      changes: [
        { kind: 'added', title: 'His sale', day: '2027-03-09', from: null }
      ],
      moving: false,
      days: [],
      retry: { tries: 1, changes: [] },
      ...more
    })
    const ran = (name: string) =>
      m.rpc.mock.calls.find(([n]) => n === name)?.[1]
    const today = () => run({ planned_at: new Date().toISOString() })

    it('plans again the same day, and its own campaign gives way', async () => {
      m.look.mockResolvedValue(hands())
      queue = [today()]
      await visit()
      expect(m.gather).toHaveBeenCalledTimes(2)
      expect(m.gather.mock.calls[1]![4].drops).toEqual([
        { item: own, reason: 'Same day as your campaign' }
      ])
      const saved = ran('adjust_autopilot_plan')
      expect(saved.drops).toHaveLength(1)
      expect(saved.note.changes).toHaveLength(1)
      // The database marks it out, or keeps his change for the next visit.
      expect(saved.look.entries[1]).toMatchObject({ own, claims: true })
      expect(saved.look.retry).toMatchObject({ tries: 1 })
      expect(ran('plan_autopilot_items')).toBeTruthy()
    })
    it('takes back what the planner says no longer fits', async () => {
      const look = hands()
      look.look.entries[1]!.day = '2027-03-12'
      m.look.mockResolvedValue(look)
      m.gather.mockResolvedValue({
        input: {
          ...plan,
          recent: [],
          angles: [],
          changes: look.changes,
          coming: [
            {
              id: own,
              title: 'Mine',
              date: '2027-03-12',
              productIds: [],
              offer: false,
              why: '',
              reusable: true
            }
          ]
        },
        industry: { key: 'home', words: 'Home' }
      })
      m.agents.mockReturnValue({})
      m.agent.mockResolvedValue({
        ok: true,
        output: {
          campaigns: [],
          take_back: [
            { id: own, why: 'It follows his sale too fast.' },
            { id: 'his', why: 'No' }
          ]
        }
      })
      queue = [today()]
      await visit()
      expect(ran('adjust_autopilot_plan').drops).toEqual([
        { item: own, reason: 'It follows his sale too fast.' }
      ])
    })
    it('waits while Klaviyo still works on his change', async () => {
      m.look.mockResolvedValue(hands({ moving: true }))
      queue = [today()]
      await visit()
      expect(m.gather).not.toHaveBeenCalled()
      expect(ran('adjust_autopilot_plan')).toBeUndefined()
    })
    it('forgets nothing when the planner does not answer', async () => {
      m.look.mockResolvedValue(hands())
      m.agents.mockReturnValue({})
      m.agent.mockResolvedValue({ ok: false, code: 'timeout' })
      queue = [today()]
      expect(await visit()).toEqual({ visited: 1, failed: 1 })
      expect(ran('adjust_autopilot_plan')).toBeUndefined()
    })
    it('only remembers the calendar when he changed nothing', async () => {
      m.look.mockResolvedValue(hands({ changes: [] }))
      queue = [today()]
      await visit()
      expect(m.gather).not.toHaveBeenCalled()
      expect(ran('adjust_autopilot_plan').note).toBeUndefined()
    })
  })
})
