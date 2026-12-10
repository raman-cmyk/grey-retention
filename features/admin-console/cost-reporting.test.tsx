import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('./actions', () => ({
  savePrompt: vi.fn(),
  usePrompt: vi.fn(),
  setAiDailyCap: vi.fn()
}))
import { CostAmount } from './cost-amount'
import { AiScreen } from './ai-screen'
import { PromptsScreen } from './prompts-screen'
import { agentEntries, agentStages } from './agents'
import type { AiUsage } from './data'
afterEach(cleanup)
const usage: AiUsage = {
  days: 30,
  since: '2026-11-11',
  cap: {
    capMicro: 1_000_000,
    updatedAt: '2026-12-10',
    spentTodayMicro: 0,
    reservedTodayMicro: 100_000
  },
  byDay: [],
  byStore: [],
  byFeature: [],
  byModel: [],
  byAgent: [],
  accounting: {
    version: 1,
    usageMicro: 0,
    estimatedMicro: 100_000,
    unclassifiedMicro: 200_000,
    budgetMicro: 300_000,
    calls: 2,
    knownCalls: 0,
    unclassifiedCalls: 1,
    failed: 0
  }
}
describe('billing evidence', () => {
  it('does not present unknown or pending billing as free', () => {
    render(
      <CostAmount
        available
        amount={{
          runs: 1,
          knownCalls: 0,
          costMicro: 0,
          estimatedMicro: 100_000
        }}
      />
    )
    expect(screen.getByText('Unconfirmed')).toBeInTheDocument()
    expect(screen.getByText('$0.10 unconfirmed')).toBeInTheDocument()
    expect(screen.queryByText('$0.00')).toBeNull()
  })
  it('keeps historical budget amounts unclassified', () => {
    render(
      <CostAmount
        available
        amount={{
          runs: 1,
          knownCalls: 0,
          costMicro: 0,
          unclassifiedCalls: 1,
          unclassifiedMicro: 200_000
        }}
      />
    )
    expect(screen.getByText('Unknown')).toBeInTheDocument()
    expect(screen.getByText('$0.20 unclassified (1 calls)')).toBeInTheDocument()
  })
  it('can report a known unbilled call as zero', () => {
    render(
      <CostAmount available amount={{ runs: 1, knownCalls: 1, costMicro: 0 }} />
    )
    expect(screen.getByText('$0.00')).toBeInTheDocument()
  })
  it('keeps a failed read unavailable instead of zero', () => {
    render(
      <PromptsScreen
        tiers={[]}
        entries={agentEntries.slice(0, 2)}
        stages={agentStages}
        prompts={{ super: true, active: [], counts: {} }}
        usage={null}
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent(
      'Cost reporting is unavailable'
    )
    expect(screen.queryByText('$0.00')).toBeNull()
    expect(screen.getAllByText('Unavailable').length).toBeGreaterThan(1)
  })
  it('includes direct background work in prompt totals and separates uncertainty', () => {
    const entry = agentEntries.find((e) => e.key === 'competitor-breakdown')!
    render(
      <PromptsScreen
        tiers={[]}
        entries={[entry]}
        stages={agentStages}
        prompts={{ super: true, active: [], counts: {} }}
        usage={{
          ...usage,
          byAgent: [
            {
              agent: entry.key,
              runs: 1,
              knownCalls: 1,
              costMicro: 1_009,
              estimatedMicro: 0,
              unclassifiedMicro: 0,
              unclassifiedCalls: 0,
              failed: 0,
              fallbacks: 0
            }
          ]
        }}
      />
    )
    const table = within(
      screen.getByRole('table', { name: `${entry.stage} agents` })
    )
    expect(table.getByText('$0.001009')).toBeInTheDocument()
    expect(table.queryByText('Job records')).toBeNull()
    expect(table.getByText('1')).toBeInTheDocument()
  })
  it('does not double count reserved platform exposure in the cap', () => {
    render(<AiScreen usage={usage} isSuper={false} />)
    expect(
      screen.getByRole('heading', {
        name: /GROS’s own allowance|GROS's own allowance/
      })
    ).toHaveTextContent('$0.10 of $1.00 today')
    expect(screen.getAllByText('Unknown').length).toBeGreaterThan(0)
    expect(
      screen.getByText(/provider invoices may differ/i)
    ).toBeInTheDocument()
  })
})
