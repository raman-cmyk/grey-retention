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
  make: vi.fn()
}))
vi.mock('./store', () => ({ autopilotRpc: () => m.rpc }))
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
})
