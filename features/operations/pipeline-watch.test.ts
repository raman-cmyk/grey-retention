// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import {
  assessPipelines,
  readPipelineFacts,
  type PipelineFacts,
  type PollFact
} from './pipeline-watch'

const now = new Date('2026-12-15T10:00:00Z')
const poll = (over: Partial<PollFact> = {}): PollFact => ({
  status: 'succeeded',
  finishedAt: '2026-12-15T09:40:00Z',
  errorCode: null,
  recorded: 2,
  duplicates: 0,
  more: false,
  ...over
})
const healthy = (): PipelineFacts => ({
  polls: [poll(), poll(), poll()],
  agentRuns: [
    { agent: 'section-tagger', verdict: 'ok', detail: '' },
    { agent: 'section-tagger', verdict: 'failed', detail: 'timeout' }
  ],
  unlabelledOld: 0,
  deadJobs: {},
  retirements: [{ name: 'gemini-3.5-flash-lite', state: 'ok', detail: '' }]
})
const keys = (f: PipelineFacts) =>
  assessPipelines(f, now).problems.map((p) => p.key)

describe('pipeline watch (OPS-WATCH-001)', () => {
  it('says nothing when everything works', () => {
    expect(assessPipelines(healthy(), now)).toEqual({
      ok: true,
      checkedAt: now.toISOString(),
      problems: []
    })
  })

  it('catches the December 2026 incident: dead label model, stuck inbox, emails waiting', () => {
    const december: PipelineFacts = {
      ...healthy(),
      polls: [1, 2, 3].map(() =>
        poll({ recorded: 0, duplicates: 1, more: true })
      ),
      agentRuns: Array.from({ length: 283 }, () => ({
        agent: 'section-tagger',
        verdict: 'failed',
        detail: 'rejected_request:http_404:billing_none'
      })),
      unlabelledOld: 90
    }
    const report = assessPipelines(december, now)
    expect(report.ok).toBe(false)
    expect(report.problems.map((p) => p.key)).toEqual([
      'inbox_stuck',
      'agent_failing:section-tagger:rejected_request:http_404',
      'labels_waiting'
    ])
    const agent = report.problems[1]
    expect(agent.severity).toBe('alarm')
    expect(agent.detail).toMatch(/283 calls.*no longer exists.*HTTP 404/)
    expect(report.problems[2].detail).toMatch(/^90 competitor emails/)
  })

  it('reports a sweep that stopped running, or never ran', () => {
    expect(
      keys({
        ...healthy(),
        polls: [poll({ finishedAt: '2026-12-15T02:00:00Z' })]
      })
    ).toEqual(['sweep_stale'])
    expect(keys({ ...healthy(), polls: [] })).toEqual(['sweep_stale'])
    // Five hours is still within the limit.
    expect(
      keys({
        ...healthy(),
        polls: [poll({ finishedAt: '2026-12-15T05:00:00Z' })]
      })
    ).toEqual([])
  })

  it('reports an inbox that keeps failing, but not one bad poll', () => {
    const bad = poll({ status: 'failed', errorCode: 'imap_auth', recorded: 0 })
    expect(keys({ ...healthy(), polls: [bad, bad, bad] })).toEqual([
      'inbox_failing'
    ])
    expect(keys({ ...healthy(), polls: [bad, poll(), poll()] })).toEqual([])
  })

  it('does not count a poll that succeeded after a retry, or one still waiting', () => {
    const retried = poll({ errorCode: 'imap_protocol_error' })
    const waiting = poll({ status: 'queued', finishedAt: null })
    expect(keys({ ...healthy(), polls: [retried, retried, retried] })).toEqual(
      []
    )
    expect(keys({ ...healthy(), polls: [poll(), waiting, waiting] })).toEqual(
      []
    )
    const retrying = poll({ status: 'retry_wait', errorCode: 'imap_auth' })
    expect(
      keys({ ...healthy(), polls: [retrying, retrying, retrying] })
    ).toEqual(['inbox_failing'])
  })

  it('needs a run of identical stuck polls; one quiet poll is normal', () => {
    const quiet = poll({ recorded: 0, duplicates: 1, more: true })
    expect(keys({ ...healthy(), polls: [quiet, poll(), quiet] })).toEqual([])
  })

  it('ignores an agent with any success, or with only a few failures', () => {
    const fail = { agent: 'copy', verdict: 'failed', detail: 'timeout' }
    expect(
      keys({
        ...healthy(),
        agentRuns: [...Array(4).fill(fail)]
      })
    ).toEqual([])
    expect(
      keys({
        ...healthy(),
        agentRuns: [
          ...Array(40).fill(fail),
          { agent: 'copy', verdict: 'ok', detail: '' }
        ]
      })
    ).toEqual([])
  })

  it('names the likely cause in plain words', () => {
    const run = (detail: string) => ({
      ...healthy(),
      agentRuns: Array(5).fill({ agent: 'plan', verdict: 'failed', detail })
    })
    const say = (detail: string) =>
      assessPipelines(run(detail), now).problems[0].detail
    expect(say('rejected_request:http_403')).toMatch(/refuses the key/)
    expect(say('unavailable:http_503')).toMatch(/down or timing out/)
    expect(say('rejected_request:http_429')).toMatch(/quota/)
  })

  it('warns when the daily AI budget keeps stopping work, apart from agent failures', () => {
    const report = assessPipelines(
      {
        ...healthy(),
        agentRuns: Array(12).fill({
          agent: 'section-tagger',
          verdict: 'failed',
          detail: 'cap_reached'
        })
      },
      now
    )
    expect(report.problems.map((p) => [p.key, p.severity])).toEqual([
      ['ai_budget_cap', 'warn']
    ])
  })

  it('lists jobs that gave up, and model retirements that need action', () => {
    expect(
      keys({
        ...healthy(),
        deadJobs: { 'inbox.label': 11, 'inbox.assets': 0, 'campaign.copy': 1 },
        retirements: [
          { name: 'a', state: 'ok', detail: '' },
          { name: 'b', state: 'soon', detail: 'x' },
          { name: 'c', state: 'retired', detail: 'y' }
        ]
      })
    ).toEqual([
      'jobs_dead:campaign.copy,inbox.label',
      'model_soon:b',
      'model_retired:c'
    ])
  })

  it('reads counts and codes only, and fails loudly when it cannot read', async () => {
    const tables: { table: string; columns: string }[] = []
    const chain = (data: unknown, extra: Record<string, unknown> = {}) => {
      const c: Record<string, unknown> = {}
      for (const m of ['eq', 'order', 'limit', 'gte', 'is', 'lt'])
        c[m] = () => c
      c.then = (resolve: (v: unknown) => void) =>
        resolve({ data, error: null, ...extra })
      return c
    }
    const db = {
      from: (table: string) => ({
        select: (columns: string) => {
          tables.push({ table, columns })
          if (table === 'agent_runs')
            return chain([
              { agent: 'section-tagger', verdict: 'failed', detail: null },
              {
                agent: 'plan',
                verdict: 'failed',
                detail:
                  'rejected_request:http_400 customer@shop.example said hi'
              }
            ])
          if (table === 'inbox_messages') return chain(null, { count: 3 })
          if (columns === 'kind')
            return chain([{ kind: 'inbox.label' }, { kind: 'inbox.label' }])
          return chain([
            {
              status: 'succeeded',
              finished_at: '2026-12-15T09:00:00Z',
              last_error_code: null,
              result: { recorded: 0, duplicates: 1, more: true }
            }
          ])
        }
      })
    }
    const facts = await readPipelineFacts(db as never, now, {
      AI_DEFAULT_PROVIDER: 'fake'
    } as unknown as NodeJS.ProcessEnv)
    expect(facts).toMatchObject({
      polls: [{ recorded: 0, duplicates: 1, more: true }],
      agentRuns: [
        { agent: 'section-tagger', detail: '' },
        {
          agent: 'plan',
          detail: 'rejected_request:http_400customershop.examplesaidhi'
        }
      ],
      unlabelledOld: 3,
      deadJobs: { 'inbox.label': 2 }
    })
    expect(tables.map((t) => t.columns).join(' ')).not.toMatch(
      /subject|from_|html|text|name|domain/
    )
    const broken = {
      from: () => ({
        select: () => {
          const c: Record<string, unknown> = {}
          for (const m of ['eq', 'order', 'limit', 'gte', 'is', 'lt'])
            c[m] = () => c
          c.then = (r: (v: unknown) => void) =>
            r({ data: null, error: { message: 'x' } })
          return c
        }
      })
    }
    await expect(readPipelineFacts(broken as never, now)).rejects.toThrow(
      'pipeline_watch_read_failed'
    )
  })
})
