// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ agent: vi.fn() }))
vi.mock('@/features/agents/runtime', () => ({ runAgent: m.agent }))
vi.mock('./closed-said', async (original) => {
  const real = await original<typeof import('./closed-said')>()
  return { ...real, closedStretches: vi.fn(real.closedStretches) }
})
import { closedStretches } from './closed-said'
import { runGrosTurn } from './worker'
import type { AiCall } from '@/features/agents/runtime'
import { emptyCheckpoint } from './agent-contract'
import { priorGrosEvidence, claimedTurnSchema } from './turn-store'
import { packQuestion } from './message-context'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
const id = '00000000-0000-4000-8000-000000000101'
const turn = {
  id,
  tenant: id,
  actor: id,
  chat: id,
  campaign: null,
  lease: id,
  question: 'Compare that with the previous month',
  history: [
    { role: 'user', body: 'Show repeat purchase revenue for November' }
  ],
  checkpoint: emptyCheckpoint()
}
const decision = (
  tools: unknown[] = [],
  message = 'Here is the comparison.'
) => ({
  ok: true,
  output: { message, tools, followUps: [], draft: null, actions: [] }
})
function database(
  claim: unknown = turn,
  prior: unknown[] = [],
  messages: unknown[] = [],
  closed: unknown[] = []
) {
  const rpc = vi.fn(async (name: string) => ({
    data: name === 'claim_gros_turn' ? claim : null,
    error: null
  }))
  const evidenceQuery = {
    select: vi.fn(() => evidenceQuery),
    eq: vi.fn(() => evidenceQuery),
    neq: vi.fn(() => evidenceQuery),
    order: vi.fn(() => evidenceQuery),
    limit: vi.fn(async () => ({ data: prior, error: null }))
  }
  const messagesQuery = {
    select: () => messagesQuery,
    eq: vi.fn(() => messagesQuery),
    order: () => messagesQuery,
    limit: async () => ({ data: messages.toReversed(), error: null })
  }
  const closedQuery = {
    select: () => closedQuery,
    eq: vi.fn(() => closedQuery),
    gte: () => closedQuery,
    order: () => closedQuery,
    limit: async () => ({ data: closed, error: null })
  }
  const db = {
    rpc,
    from: (table: string) =>
      table === 'closed_days'
        ? closedQuery
        : table === 'gros_turns'
          ? evidenceQuery
          : table === 'chat_messages'
            ? messagesQuery
            : {
                select: () => ({
                  eq: () => ({
                    single: async () => ({
                      data: { timezone: 'Asia/Kathmandu' },
                      error: null
                    })
                  })
                })
              }
  }
  return {
    db: db as unknown as SupabaseClient<Database>,
    rpc,
    evidenceQuery,
    messagesQuery,
    closedQuery
  }
}
beforeEach(() => vi.clearAllMocks())
describe('durable GROS investigation', () => {
  it('gives the agent the current campaign context without duplicating the current user turn', async () => {
    const context =
      'Selected campaign date: 2026-12-25. Audience: repeat buyers.'
    const latest = packQuestion('Make the offer clearer.', context)
    const prior = { role: 'assistant', body: 'Here is the current draft.' }
    const { db } = database({
      ...turn,
      question: latest,
      history: [prior, { role: 'user', body: latest }]
    })
    m.agent.mockResolvedValueOnce(decision())
    await runGrosTurn(db, id, { ai: vi.fn() })
    expect(m.agent).toHaveBeenCalledWith(
      expect.objectContaining({ reasoningEffort: 'low' }),
      expect.objectContaining({
        question: 'Make the offer clearer.',
        campaignContext: context,
        history: [prior]
      }),
      expect.any(Object)
    )
  })
  it('gives every step a fresh brand snapshot without a tool step', async () => {
    const { db } = database()
    const snapshot = {
      brand: { brand_name: 'Cedar & Co' },
      offers: { maxDiscountPercent: 15, codes: ['WELCOME10'] },
      campaigns: Array.from({ length: 20 }, (_, i) => ({ id: String(i) }))
    }
    const execute = vi.fn()
    m.agent.mockResolvedValueOnce(decision())
    await runGrosTurn(db, id, {
      ai: vi.fn(),
      tools: { execute },
      snapshot: async () => snapshot
    })
    const input = m.agent.mock.calls[0]![1]
    expect(input.workspace.brand).toEqual(snapshot.brand)
    expect(input.workspace.campaigns).toHaveLength(15)
    expect(execute).not.toHaveBeenCalled()
  })
  it('leaves out a failed or oversized snapshot and still answers', async () => {
    for (const read of [
      async () => ({ error: 'workspace_unavailable' }),
      async () => {
        throw new Error('offline')
      },
      async () => ({ brand: { voice: 'x'.repeat(13000) } })
    ]) {
      m.agent.mockResolvedValueOnce(decision())
      await runGrosTurn(database().db, id, {
        ai: vi.fn(),
        tools: { execute: vi.fn() },
        snapshot: read
      })
      expect(m.agent.mock.lastCall![1].workspace).toBeUndefined()
    }
  })
  it('hears a declined rule only in a private chat of who declined it (GROS-PRIV-002)', async () => {
    const owner = '00000000-0000-4000-8000-000000000001'
    const staff = '00000000-0000-4000-8000-000000000005'
    const declined = 'Never name our supplier'
    const rules = [
      { status: 'active', rule: 'Never say cheap', kind: 'dont', revision: 1 },
      { status: 'retired', rule: declined, retired_by: owner }
    ].map((r) => ({ ...r, tenant_id: id, source: 'owner_rule' }))
    const reply = async (actor: string, visibility: string) => {
      const { db, rpc } = database({
        ...turn,
        actor,
        question: 'Never name our supplier in an email'
      })
      const from = db.from.bind(db) as (table: string) => unknown
      const rows: Record<string, Record<string, unknown>[]> = {
        agent_memory_rules: rules,
        conversations: [{ id, tenant_id: id, creator_id: actor, visibility }]
      }
      const reads = {
        ...db,
        from: (table: string) => {
          if (!rows[table]) return from(table)
          let found = rows[table]
          const query = {
            select: () => query,
            eq: (column: string, value: unknown) => {
              found = found.filter((r) => r[column] === value)
              return query
            },
            order: () => query,
            limit: async () => ({ data: found, error: null }),
            maybeSingle: async () => ({ data: found[0] ?? null, error: null })
          }
          return query
        }
      }
      const heard = {
        kind: 'dont',
        rule: declined,
        words: [],
        because: 'said_always',
        quote: 'Never name our supplier',
        earlier_quote: null
      }
      const said = decision()
      m.agent.mockResolvedValueOnce({
        ...said,
        output: { ...said.output, rule: heard }
      })
      await runGrosTurn(reads as unknown as typeof db, id, { ai: vi.fn() })
      return {
        told: m.agent.mock.lastCall![1].rules_turned_down,
        offered: JSON.stringify(rpc.mock.calls).includes(declined)
      }
    }
    expect(await reply(owner, 'private')).toEqual({
      told: [declined],
      offered: false
    })
    // Others read a shared chat: not told, and still not offered again.
    expect(await reply(owner, 'shared')).toEqual({
      told: undefined,
      offered: false
    })
    // Somebody else is told nothing, and gets the offer from their own words.
    expect(await reply(staff, 'private')).toEqual({
      told: undefined,
      offered: true
    })
  })
  const okRun = (model: string) => ({
    ok: true as const,
    content: {},
    provider: 'anthropic' as const,
    model,
    costMicro: 0,
    inputTokens: 0,
    outputTokens: 0,
    settled: true
  })
  const call = {
    tenantId: id,
    callerKey: 'step',
    purpose: 'copy' as const,
    request: {
      system: 's',
      user: 'u',
      responseKind: 'json' as const,
      maxOutputTokens: 10,
      temperature: 0
    }
  }
  it('sends a hard question to the deep model and an easy one to the cheap model', async () => {
    for (const [question, expected] of [
      ['Why did revenue drop in November?', 'deep'],
      ['Write a short subject line for our candle', 'cheap']
    ] as const) {
      const ai = vi.fn<AiCall>(async () => okRun('cheap'))
      const deepAi = vi.fn<AiCall>(async () => okRun('deep'))
      m.agent.mockResolvedValueOnce(decision())
      await runGrosTurn(database({ ...turn, question, history: [] }).db, id, {
        ai,
        deepAi,
        tools: { execute: vi.fn() }
      })
      const result = await m.agent.mock.lastCall![2].ai(call)
      expect(result.model).toBe(expected)
      expect((expected === 'deep' ? deepAi : ai).mock.calls[0]![0]).toEqual(
        expect.objectContaining({
          budgetGroup: { kind: 'reference-email', id: turn.id }
        })
      )
    }
  })
  it('falls back to the cheap model when the deep model fails, but not past the allowance', async () => {
    const ai = vi.fn(async () => okRun('cheap'))
    const deepAi = vi.fn(async () => ({
      ok: false as const,
      code: 'unavailable' as const
    }))
    m.agent.mockResolvedValueOnce(decision())
    await runGrosTurn(
      database({ ...turn, question: 'audit my flows', history: [] }).db,
      id,
      { ai, deepAi, tools: { execute: vi.fn() } }
    )
    expect((await m.agent.mock.lastCall![2].ai(call)).model).toBe('cheap')
    const capped = vi.fn(async () => ({
      ok: false as const,
      code: 'cap_reached' as const
    }))
    const cheap = vi.fn(async () => okRun('cheap'))
    m.agent.mockResolvedValueOnce(decision())
    await runGrosTurn(
      database({ ...turn, question: 'audit my flows', history: [] }).db,
      id,
      { ai: cheap, deepAi: capped, tools: { execute: vi.fn() } }
    )
    expect((await m.agent.mock.lastCall![2].ai(call)).code).toBe('cap_reached')
    expect(cheap).not.toHaveBeenCalled()
  })
  it('shares the stable turn budget with preparation calls before choosing a design', async () => {
    const { db } = database()
    const ai = vi.fn(async () => ({
      ok: true as const,
      content: {},
      provider: 'fake' as const,
      model: 'fake',
      costMicro: 0,
      inputTokens: 0,
      outputTokens: 0,
      settled: true
    }))
    m.agent.mockResolvedValueOnce(decision())
    await runGrosTurn(db, id, { ai })
    const context = m.agent.mock.calls[0]![2]
    await context.ai({
      tenantId: id,
      callerKey: 'preparation',
      purpose: 'plan',
      request: {
        system: 'Check the source',
        user: 'Prepare',
        responseKind: 'json',
        maxOutputTokens: 100,
        temperature: 0
      }
    })
    expect(ai).toHaveBeenCalledWith(
      expect.objectContaining({
        budgetGroup: { kind: 'reference-email', id: turn.id },
        purpose: 'plan'
      })
    )
  })
  const replicaRequest = {
    source: 'library' as const,
    id,
    title: 'New brand email',
    brief: 'Match the chosen design for our bestseller',
    plannedDate: null
  }
  const replicaProgress = {
    request: replicaRequest,
    attempt: 0,
    inFlight: false,
    candidate: null,
    digest: null,
    issues: []
  }
  it('checkpoints the replication request before dispatching a separate bounded model step', async () => {
    const { db, rpc } = database()
    m.agent.mockResolvedValueOnce({
      ...decision(),
      output: { ...decision().output, replica: replicaRequest }
    })
    const replicate = vi.fn()
    await runGrosTurn(db, id, { ai: vi.fn(), replicate })
    expect(replicate).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenCalledWith(
      'save_gros_turn',
      expect.objectContaining({
        checkpoint: expect.objectContaining({ replica: replicaProgress }),
        release: true
      })
    )
  })
  it('saves the checked complete replica before exposing its work link', async () => {
    const { db, rpc } = database({
      ...turn,
      checkpoint: { ...emptyCheckpoint(), replica: replicaProgress }
    })
    const proposal = {
      kind: 'email',
      title: 'New brand email',
      summary: 'Brand replica',
      content: 'Complete checked design',
      steps: []
    }
    rpc.mockImplementation(async (name: string) => ({
      data:
        name === 'claim_gros_turn'
          ? {
              ...turn,
              checkpoint: { ...emptyCheckpoint(), replica: replicaProgress }
            }
          : name === 'save_gros_work_proposal'
            ? { id, kind: 'email', title: proposal.title }
            : null,
      error: null
    }))
    const replicate = vi.fn(async () => ({
      kind: 'ready' as const,
      proposal: { ...proposal, kind: 'email' as const },
      limitations: []
    }))
    await runGrosTurn(db, id, { ai: vi.fn(), replicate })
    expect(m.agent).not.toHaveBeenCalled()
    expect(replicate).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        tenant: id,
        chat: id,
        turn: id,
        progress: replicaProgress
      }),
      expect.any(Object)
    )
    const calls = rpc.mock.calls as unknown as [
      string,
      Record<string, unknown>
    ][]
    const persisted = calls.findIndex(([n]) => n === 'save_gros_work_proposal')
    const final = calls.findIndex(
      ([n, args]) => n === 'save_gros_turn' && !!args.answer
    )
    expect(persisted).toBeGreaterThan(-1)
    expect(final).toBeGreaterThan(persisted)
    expect(JSON.parse(calls[final]![1].answer as string).artifacts).toEqual([
      { id, kind: 'email', title: proposal.title }
    ])
  })
  it('does not replay an interrupted replication model call', async () => {
    const { db, rpc } = database({
      ...turn,
      checkpoint: {
        ...emptyCheckpoint(),
        replica: { ...replicaProgress, inFlight: true }
      }
    })
    const replicate = vi.fn()
    await runGrosTurn(db, id, { ai: vi.fn(), replicate })
    expect(replicate).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenCalledWith(
      'save_gros_turn',
      expect.objectContaining({
        failed: true,
        answer: expect.stringContaining('unknown outcome')
      })
    )
  })
  it('checkpoints a repair without saving an unchecked substitute', async () => {
    const { db, rpc } = database({
      ...turn,
      checkpoint: { ...emptyCheckpoint(), replica: replicaProgress }
    })
    const repair = {
      ...replicaProgress,
      attempt: 1 as const,
      issues: ['Fix the source image']
    }
    const replicate = vi.fn(async () => ({
      kind: 'repair' as const,
      progress: repair
    }))
    await runGrosTurn(db, id, { ai: vi.fn(), replicate })
    expect(rpc).not.toHaveBeenCalledWith(
      'save_gros_work_proposal',
      expect.anything()
    )
    expect(rpc).toHaveBeenCalledWith(
      'save_gros_turn',
      expect.objectContaining({
        release: true,
        checkpoint: expect.objectContaining({ replica: repair })
      })
    )
  })
  it('saves an inline email even when the model omits the optional proposal', async () => {
    const { db, rpc } = database()
    const draft = {
      title: 'Product education',
      subject: 'One useful idea',
      preview: 'A helpful detail',
      body: 'The complete email, including its CTA.'
    }
    m.agent.mockResolvedValueOnce({
      ...decision(),
      output: { ...decision().output, draft, proposal: null }
    })
    rpc.mockImplementation(async (name: string) => ({
      data:
        name === 'claim_gros_turn'
          ? turn
          : name === 'save_gros_work_proposal'
            ? { id, kind: 'email', title: draft.title }
            : null,
      error: null
    }))
    await runGrosTurn(db, id, { ai: vi.fn(), tools: { execute: vi.fn() } })
    const calls = rpc.mock.calls as unknown as [
      string,
      Record<string, unknown>
    ][]
    const persisted = calls.find(
      ([name]) => name === 'save_gros_work_proposal'
    )!
    expect(persisted[1]).toMatchObject({
      turn: id,
      lease: id,
      proposal: { kind: 'email', title: draft.title, steps: [] }
    })
    expect(JSON.stringify(persisted[1].proposal)).toContain(draft.subject)
    expect(JSON.stringify(persisted[1].proposal)).toContain(draft.preview)
    expect(JSON.stringify(persisted[1].proposal)).toContain(draft.body)
    const saved = calls.find(([name]) => name === 'save_gros_turn')!
    expect(calls.indexOf(persisted)).toBeLessThan(calls.indexOf(saved))
    expect(JSON.parse(saved[1].answer as string)).toMatchObject({
      draft,
      artifacts: [{ id, kind: 'email', title: draft.title }]
    })
  })
  it('never saves separate work from the chat of "Send an email"', async () => {
    const asked = packQuestion('A sale on the balm', 'Send an email chat.')
    const { db, rpc } = database({ ...turn, question: asked, history: [] })
    m.agent.mockResolvedValueOnce({
      ...decision(),
      output: {
        ...decision().output,
        draft: { title: 'Sale', subject: 'S', preview: 'P', body: 'B' },
        proposal: null
      }
    })
    await runGrosTurn(db, id, { ai: vi.fn(), tools: { execute: vi.fn() } })
    const names = rpc.mock.calls.map(([name]) => name)
    expect(names).not.toContain('save_gros_work_proposal')
    expect(names).toContain('save_gros_turn')
  })
  it('does not report a saved email when persistence fails', async () => {
    const { db, rpc } = database()
    m.agent.mockResolvedValueOnce({
      ...decision(),
      output: {
        ...decision().output,
        message: 'Your draft is saved.',
        draft: {
          title: 'A note',
          subject: 'One idea',
          preview: 'Details',
          body: 'Email copy.'
        }
      }
    })
    rpc.mockImplementation(async (name: string) => ({
      data: name === 'claim_gros_turn' ? turn : null,
      error: null
    }))
    await runGrosTurn(db, id, { ai: vi.fn(), tools: { execute: vi.fn() } })
    const saved = (
      rpc.mock.calls as unknown as [string, Record<string, unknown>][]
    ).find(([name]) => name === 'save_gros_turn')!
    expect(saved[1].failed).toBe(true)
    expect(saved[1].answer).not.toContain('Your draft is saved.')
    expect(saved[1].answer).not.toContain('artifacts')
  })
  it('preserves the complete explicit proposal instead of replacing it with inline copy', async () => {
    const { db, rpc } = database()
    const proposal = {
      kind: 'flow',
      title: 'Welcome flow',
      summary: 'Three-email sequence.',
      content: 'Full sequence and filters.',
      steps: []
    }
    m.agent.mockResolvedValueOnce({
      ...decision(),
      output: {
        ...decision().output,
        proposal,
        draft: {
          title: 'First email',
          subject: 'Welcome',
          preview: 'Start here',
          body: 'First email only.'
        }
      }
    })
    rpc.mockImplementation(async (name: string) => ({
      data:
        name === 'claim_gros_turn'
          ? turn
          : name === 'save_gros_work_proposal'
            ? { id, kind: 'flow', title: proposal.title }
            : null,
      error: null
    }))
    await runGrosTurn(db, id, { ai: vi.fn(), tools: { execute: vi.fn() } })
    const persisted = (
      rpc.mock.calls as unknown as [string, Record<string, unknown>][]
    ).find(([name]) => name === 'save_gros_work_proposal')!
    expect(persisted[1].proposal).toEqual(proposal)
  })
  it.each(['calendar', 'earlier_chats'])(
    'never saves the %s read with the chat, so nobody else in it can read it',
    async (name) => {
      const { db, rpc } = database(turn)
      m.agent
        .mockResolvedValueOnce({
          ok: true,
          output: {
            message: 'Checking',
            tools: [
              { name, question: null, id: null },
              { name: 'flow_results', question: null, id: null }
            ],
            followUps: [],
            draft: null
          }
        })
        .mockResolvedValueOnce({
          ok: true,
          output: {
            message: 'One email.',
            tools: [],
            followUps: [],
            draft: null
          }
        })
      await runGrosTurn(db, id, {
        ai: vi.fn(),
        tools: {
          execute: vi.fn(async (tool) => ({
            tool,
            label: tool.name,
            data: { title: `private ${tool.name}` }
          }))
        }
      })
      // The model itself did see it in this run.
      expect(JSON.stringify(m.agent.mock.calls.at(-1)?.[1])).toContain(
        `private ${name}`
      )
      const saved = (
        rpc.mock.calls as unknown as [string, Record<string, unknown>][]
      ).filter(([name]) => name === 'save_gros_turn')
      expect(saved.length).toBeGreaterThan(3)
      expect(JSON.stringify(saved)).not.toContain(`private ${name}`)
      expect(JSON.stringify(saved)).toContain('private flow_results')
    }
  )
  it('keeps the newest resource evidence and bounds history without cutting a JSON result', async () => {
    const observation = {
      tool: { name: 'flow_detail', question: null, id: 'flow123' },
      label: 'Flow',
      data: { steps: 11 }
    }
    const { db } = database(turn, [
      {
        checkpoint: { ...emptyCheckpoint(), observations: [observation] },
        created_at: '2026-12-05T10:00:00Z'
      },
      {
        checkpoint: {
          ...emptyCheckpoint(),
          observations: [
            { ...observation, data: { steps: 4 } },
            {
              ...observation,
              tool: { ...observation.tool, id: 'huge' },
              data: { text: 'x'.repeat(17000) }
            }
          ]
        },
        created_at: '2026-12-04T10:00:00Z'
      }
    ])
    const result = await priorGrosEvidence(db, claimedTurnSchema.parse(turn))
    expect(result).toHaveLength(1)
    expect(result[0]!.observation.data).toEqual({ steps: 11 })
  })
  it('retains the full prior flow evidence across follow-ups and scopes the history read', async () => {
    const evidence = {
      tool: { name: 'flow_detail' as const, question: null, id: 'flow123' },
      label: 'Klaviyo flow detail',
      data: {
        actions: Array.from({ length: 11 }, (_, index) => ({ step: index + 1 }))
      }
    }
    const { db, rpc, evidenceQuery } = database(turn, [
      {
        checkpoint: { ...emptyCheckpoint(), observations: [evidence] },
        created_at: '2026-12-05T10:00:00Z'
      }
    ])
    m.agent.mockResolvedValueOnce(
      decision([], 'The definition has eleven steps.')
    )
    await runGrosTurn(db, id, { ai: vi.fn(), tools: { execute: vi.fn() } })
    expect(m.agent.mock.calls[0]![1].priorEvidence[0].observation).toEqual(
      evidence
    )
    expect(m.agent.mock.calls[0]![0].reasoningEffort).toBe('low')
    expect(evidenceQuery.eq).toHaveBeenCalledWith('tenant_id', turn.tenant)
    expect(evidenceQuery.eq).toHaveBeenCalledWith('conversation_id', turn.chat)
    expect(evidenceQuery.neq).toHaveBeenCalledWith('id', turn.id)
    const saved = rpc.mock.calls.filter(
      (c) => c[0] === 'save_gros_turn'
    ) as unknown as [string, { answer: string }][]
    expect(JSON.parse(saved.at(-1)![1].answer).source).toContain(
      'checked 2026-12-05'
    )
  })
  it('retries a temporary model failure with saved findings without repeating analytics', async () => {
    const tool = {
      name: 'analytics' as const,
      question: 'Customer lifetime value',
      id: null
    }
    const first = database()
    m.agent
      .mockResolvedValueOnce(decision([tool]))
      .mockResolvedValueOnce({ ok: false, code: 'unavailable' })
    const execute = vi.fn(async () => ({
      tool,
      label: 'Klaviyo analytics',
      data: { answer: 'Current CLV' }
    }))
    await runGrosTurn(first.db, id, { ai: vi.fn(), tools: { execute } })
    const saves = first.rpc.mock.calls.filter(
      (c) => c[0] === 'save_gros_turn'
    ) as unknown as [string, Record<string, unknown>][]
    const saved = saves.at(-1)![1]
    expect(saved.release).toBe(true)
    const resumed = database({ ...turn, checkpoint: saved.checkpoint })
    m.agent.mockResolvedValueOnce(decision([], 'Here is the current CLV.'))
    await runGrosTurn(resumed.db, id, { ai: vi.fn(), tools: { execute } })
    expect(execute).toHaveBeenCalledTimes(1)
    expect(
      m.agent.mock.calls[2]![1].checkpoint.observations[0].data.answer
    ).toBe('Current CLV')
  })
  it('stores failure text directly so an error cannot flash as a JSON payload', async () => {
    const { db, rpc } = database()
    m.agent.mockResolvedValueOnce({ ok: false, code: 'cap_reached' })
    await runGrosTurn(db, id, { ai: vi.fn(), tools: { execute: vi.fn() } })
    const saved = rpc.mock.calls.filter(
      (c) => c[0] === 'save_gros_turn'
    ) as unknown as [string, { answer: string; failed: boolean }][]
    expect(saved.at(-1)![1]).toMatchObject({
      failed: true,
      answer: expect.stringContaining('not enough GROS credits')
    })
    expect(saved.at(-1)![1].answer.startsWith('{')).toBe(false)
  })
  it('retains a slow model’s pending tools across a time slice without buying the same decision again', async () => {
    const tool = { name: 'workspace' as const, question: null, id: null }
    let clock = 0
    const first = database()
    m.agent.mockImplementationOnce(async () => {
      clock = 70000
      return decision([tool], 'Checking the brand')
    })
    const execute = vi.fn(async () => ({
      tool,
      label: 'Brand and workspace',
      data: { brand: 'Saved brand' }
    }))
    await runGrosTurn(first.db, id, {
      ai: vi.fn(),
      tools: { execute },
      now: () => clock
    })
    expect(execute).not.toHaveBeenCalled()
    const saves = first.rpc.mock.calls.filter(
      (c) => c[0] === 'save_gros_turn'
    ) as unknown as [string, Record<string, unknown>][]
    const saved = saves.at(-1)![1]
    expect(saved.release).toBe(true)
    expect(saved.checkpoint).toMatchObject({ steps: 1, pendingTools: [tool] })
    const resumed = database({ ...turn, checkpoint: saved.checkpoint })
    m.agent.mockResolvedValueOnce(decision())
    await runGrosTurn(resumed.db, id, {
      ai: vi.fn(),
      tools: { execute },
      now: () => 0
    })
    expect(execute).toHaveBeenCalledTimes(1)
    expect(m.agent).toHaveBeenCalledTimes(2)
    expect(m.agent.mock.calls[1]![1].checkpoint.pendingTools).toEqual([])
    expect(m.agent.mock.calls[1]![1].checkpoint.observations).toHaveLength(1)
  })
  it('uses follow-up context, checkpoints tool intent and persists the final sourced reply', async () => {
    const { db, rpc } = database()
    const tool = {
      name: 'analytics' as const,
      question: 'Compare October and November repeat purchase revenue',
      id: null
    }
    m.agent
      .mockResolvedValueOnce(decision([tool], 'Checking revenue'))
      .mockResolvedValueOnce(decision())
    const execute = vi.fn(async () => ({
      tool,
      label: 'Klaviyo analytics',
      data: { answer: 'A supported result' }
    }))
    await runGrosTurn(db, id, { ai: vi.fn(), tools: { execute } })
    expect(m.agent.mock.calls[0]![1].history).toEqual(turn.history)
    expect(m.agent.mock.calls[0]![1].timezone).toBe('Asia/Kathmandu')
    expect(m.agent.mock.calls[0]![0].reasoningEffort).toBe('none')
    expect(m.agent.mock.calls[1]![0].reasoningEffort).toBe('low')
    expect(execute).toHaveBeenCalledTimes(1)
    const saves = rpc.mock.calls.filter(
      (c) => c[0] === 'save_gros_turn'
    ) as unknown as [string, Record<string, unknown>][]
    expect(saves[0]?.[1].progress).toBe('Checking klaviyo analytics')
    expect(JSON.stringify(saves.at(-1)?.[1].answer)).toContain(
      'Here is the comparison.'
    )
    expect(JSON.stringify(saves.at(-1)?.[1].answer)).toContain(
      'Klaviyo analytics'
    )
  })
  it('offers a discount code only when he wrote it himself (GROS-SMART-002)', async () => {
    const teammate = '00000000-0000-4000-8000-000000000999'
    const stored = async (
      question: string,
      earlier: { role: string; actor_id: string | null; body: string }[] = []
    ) => {
      const { db, rpc, messagesQuery } = database(
        { ...turn, question, history: [] },
        [],
        [...earlier, { role: 'user', actor_id: id, body: question }]
      )
      m.agent.mockResolvedValueOnce({
        ok: true,
        output: {
          ...decision().output,
          code: { code: 'SPRING15', percent: 15, expires: '2027-01-10' }
        }
      })
      await runGrosTurn(db, id, {
        ai: vi.fn(),
        tools: { execute: vi.fn() },
        now: () => Date.parse('2026-12-29T12:00:00Z')
      })
      const saved = rpc.mock.calls.flatMap((call) => {
        const answer = (call as unknown as [string, { answer?: string }])[1]
          ?.answer
        return answer ? [JSON.parse(answer)] : []
      })
      expect(saved).toHaveLength(1)
      for (const own of [
        ['tenant_id', id],
        ['conversation_id', id]
      ])
        expect(messagesQuery.eq).toHaveBeenCalledWith(...own)
      return saved[0].code
    }
    expect(
      await stored('I made code SPRING15, 15% off until January 10')
    ).toEqual({ code: 'SPRING15', percent: 15, expires: '2027-01-10' })
    expect(await stored('Can you think of a spring code?')).toBeUndefined()
    const code = 'I made code SPRING15'
    expect(
      await stored('It gives 15%', [{ role: 'user', actor_id: id, body: code }])
    ).toMatchObject({ code: 'SPRING15' })
    // A teammate wrote it, or GROS suggested it and he only clicked.
    expect(
      await stored('Save it, 15%', [
        { role: 'user', actor_id: teammate, body: code }
      ])
    ).toBeUndefined()
    expect(
      await stored('Save SPRING15 with 15% off', [
        {
          role: 'assistant',
          actor_id: null,
          body: JSON.stringify({
            format: 'gros-answer-v1',
            blocks: [{ type: 'text', text: 'What next?' }],
            followUps: ['Save SPRING15 with 15% off '],
            source: ''
          })
        }
      ])
    ).toBeUndefined()
  })
  it('offers a day only when he wrote it himself (GROS-SMART-008)', async () => {
    const stored = async (
      question: string,
      event: unknown,
      earlier: { role: string; actor_id: string | null; body: string }[] = []
    ) => {
      const { db, rpc } = database(
        { ...turn, question, history: [] },
        [],
        [...earlier, { role: 'user', actor_id: id, body: question }]
      )
      m.agent.mockResolvedValueOnce({
        ok: true,
        output: { ...decision().output, event }
      })
      await runGrosTurn(db, id, {
        ai: vi.fn(),
        tools: { execute: vi.fn() },
        // A Tuesday.
        now: () => Date.parse('2026-12-29T12:00:00Z')
      })
      const saved = rpc.mock.calls.flatMap((call) => {
        const answer = (call as unknown as [string, { answer?: string }])[1]
          ?.answer
        return answer ? [JSON.parse(answer)] : []
      })
      expect(saved).toHaveLength(1)
      return saved[0].event
    }
    const yearly = {
      name: 'Brand anniversary',
      date: '2027-03-14',
      every_year: true
    }
    expect(await stored('Our anniversary is 14 March', yearly)).toEqual({
      name: 'Brand anniversary',
      date: '2027-03-14',
      everyYear: true
    })
    expect(await stored('When is our anniversary?', yearly)).toBeUndefined()
    const launch = {
      name: 'Candle launch',
      date: '2027-01-08',
      every_year: false
    }
    const said = 'The candle launch is next Friday'
    expect(await stored(said, launch)).toMatchObject({ date: '2027-01-08' })
    // "Next Friday" in an older message was another Friday.
    expect(
      await stored('thanks', launch, [
        { role: 'user', actor_id: id, body: said }
      ])
    ).toBeUndefined()
    // A teammate said it.
    expect(
      await stored('Remember that day', yearly, [
        {
          role: 'user',
          actor_id: '00000000-0000-4000-8000-000000000999',
          body: 'Our anniversary is 14 March'
        }
      ])
    ).toBeUndefined()
  })
  it('offers closed days only when he wrote them himself (GROS-SMART-011)', async () => {
    const stored = async (
      question: string,
      closed: unknown,
      earlier: { role: string; actor_id: string | null; body: string }[] = []
    ) => {
      const { db, rpc } = database(
        { ...turn, question, history: [] },
        [],
        [...earlier, { role: 'user', actor_id: id, body: question }]
      )
      m.agent.mockResolvedValueOnce({
        ok: true,
        output: { ...decision().output, closed }
      })
      await runGrosTurn(db, id, {
        ai: vi.fn(),
        tools: { execute: vi.fn() },
        // A Tuesday.
        now: () => Date.parse('2026-12-29T12:00:00Z')
      })
      const saved = rpc.mock.calls.flatMap((call) => {
        const answer = (call as unknown as [string, { answer?: string }])[1]
          ?.answer
        return answer ? [JSON.parse(answer)] : []
      })
      expect(saved).toHaveLength(1)
      return saved[0].closed
    }
    const days = { from: '2027-01-04', to: '2027-01-10' }
    expect(await stored('We are closed 4 to 10 January', days)).toEqual(days)
    expect(await stored('No emails next week please', days)).toEqual(days)
    expect(await stored('When are we closed?', days)).toBeUndefined()
    // A mistake in reading his days costs the button, not the reply.
    vi.mocked(closedStretches).mockImplementationOnce(() => {
      throw new Error('no such day')
    })
    expect(await stored('We are closed 4 to 10 January', days)).toBeUndefined()
    // "Next week" in an older message was another week.
    expect(
      await stored('thanks', days, [
        { role: 'user', actor_id: id, body: 'No emails next week please' }
      ])
    ).toBeUndefined()
    // A teammate said it.
    expect(
      await stored('Remember that', days, [
        {
          role: 'user',
          actor_id: '00000000-0000-4000-8000-000000000999',
          body: 'We are closed 4 to 10 January'
        }
      ])
    ).toBeUndefined()
  })
  it('shows how to write closed days it could not check, and names a planned email on them (GROS-SMART-011)', async () => {
    const said = 'We are closed the second week after New Year'
    const { db, rpc, closedQuery } = database(
      { ...turn, question: said, history: [] },
      [],
      [{ role: 'user', actor_id: id, body: said }],
      [{ id: 'c1', starts_on: '2027-01-03', ends_on: '2027-01-05' }]
    )
    const campaign = {
      title: 'Winter tea',
      channel: 'email_design',
      date: '2027-01-04',
      goal: 'Sell tea',
      reference: null
    }
    m.agent.mockResolvedValueOnce({
      ok: true,
      output: {
        ...decision().output,
        campaignUi: {
          type: 'plan',
          title: 'January',
          campaigns: [
            campaign,
            { ...campaign, title: 'Open again', date: '2027-01-06' }
          ]
        },
        closed: { from: '2027-01-11', to: '2027-01-17' }
      }
    })
    await runGrosTurn(db, id, {
      ai: vi.fn(),
      tools: { execute: vi.fn() },
      now: () => Date.parse('2026-12-29T12:00:00Z')
    })
    const saved = rpc.mock.calls.flatMap((call) => {
      const answer = (call as unknown as [string, { answer?: string }])[1]
        ?.answer
      return answer ? [JSON.parse(answer)] : []
    })[0]
    expect(saved.closed).toBeUndefined()
    expect(saved.closedHelp).toBe(true)
    expect(JSON.stringify(saved.blocks)).toContain(
      'You are closed on the day of: “Winter tea”'
    )
    expect(JSON.stringify(saved.blocks)).not.toContain('Open again')
    // Nothing is dropped from the plan without a word.
    expect(saved.campaignUi.campaigns).toHaveLength(2)
    expect(closedQuery.eq).toHaveBeenCalledWith('tenant_id', turn.tenant)
  })
  it.each([4, 15])(
    'keeps a very long reply, its plan of %i emails and the line about closed days (GROS-SMART-011)',
    async (emails) => {
      const said = `Plan ${emails} emails for January`
      const { db, rpc } = database(
        { ...turn, question: said, history: [] },
        [],
        [{ role: 'user', actor_id: id, body: said }],
        [{ id: 'c1', starts_on: '2027-01-03', ends_on: '2027-01-05' }]
      )
      m.agent.mockResolvedValueOnce({
        ok: true,
        output: {
          ...decision().output,
          message: 'Here is why. '.repeat(380),
          campaignUi: {
            type: 'plan',
            title: 'January',
            campaigns: Array.from({ length: emails }, (_, n) => ({
              title: `Winter tea ${n + 1} ${'for cold evenings '.repeat(3)}`,
              channel: 'email_design',
              date: `2027-01-${String(n + 1).padStart(2, '0')}`,
              goal: 'Sell more winter tea to people who bought it before. '.repeat(
                3
              ),
              reference: null
            }))
          }
        }
      })
      await runGrosTurn(db, id, {
        ai: vi.fn(),
        tools: { execute: vi.fn() },
        now: () => Date.parse('2026-12-29T12:00:00Z')
      })
      const saved = rpc.mock.calls.flatMap((call) => {
        const answer = (call as unknown as [string, { answer?: string }])[1]
          ?.answer
        return answer ? [answer] : []
      })[0]!
      expect(saved.length).toBeLessThanOrEqual(8000)
      const answer = JSON.parse(saved)
      expect(answer.blocks[0].text).toMatch(
        /^You are closed on the day of: “Winter tea 3 /
      )
      // The end of the reply is cut, and he can read that it is.
      expect(answer.blocks[0].text).toMatch(
        /Here is why\.[^]*\[Answer shortened/
      )
      expect(answer.campaignUi.campaigns).toHaveLength(emails)
    }
  )
  it('offers no code or day inside a chat that prepares one email', async () => {
    const said = packQuestion(
      'Spring sale 14 March, use SPRING15, 15% off. We are closed 14 March',
      'Send an email chat.'
    )
    const { db, rpc } = database(
      { ...turn, question: said },
      [],
      [{ role: 'user', actor_id: id, body: said }]
    )
    m.agent.mockResolvedValueOnce({
      ok: true,
      output: {
        ...decision().output,
        code: { code: 'SPRING15', percent: 15, expires: null },
        event: { name: 'Spring sale', date: '2027-03-14', every_year: true },
        closed: { from: '2027-03-14', to: '2027-03-14' }
      }
    })
    await runGrosTurn(db, id, { ai: vi.fn(), tools: { execute: vi.fn() } })
    const saved = JSON.stringify(rpc.mock.calls)
    expect(saved).toContain('Here is the comparison.')
    expect(saved).not.toContain('SPRING15')
    expect(saved).not.toContain('Spring sale')
    expect(saved).not.toContain('2027-03-14')
  })
  it('answers with a private read although each model step is slow', async () => {
    // 36 seconds a step: one run has time for one step only.
    let clock = Date.parse('2026-12-29T12:00:00Z')
    let checkpoint: unknown = emptyCheckpoint()
    const answers: string[] = []
    const look = { name: 'earlier_chats' as const, question: null, id: null }
    const execute = vi.fn(async (tool) => ({
      tool,
      label: 'Earlier chats',
      data: { chats: 'private words 😀'.slice(0, -1) }
    }))
    m.agent.mockImplementation(async (_, input) => {
      clock += 36_000
      return JSON.stringify(input).includes('private words')
        ? decision([], 'You asked for it in May.')
        : decision([look])
    })
    let runs = 0
    while (!answers.length && runs < 4) {
      runs++
      const { db, rpc } = database({ ...turn, checkpoint })
      await runGrosTurn(db, id, {
        ai: vi.fn(),
        tools: { execute },
        now: () => clock
      })
      for (const [name, args] of rpc.mock.calls as unknown as [
        string,
        { checkpoint: unknown; answer?: string }
      ][])
        if (name === 'save_gros_turn') {
          expect(JSON.stringify(args)).not.toContain('private words')
          checkpoint = args.checkpoint
          if (args.answer) answers.push(args.answer)
        }
    }
    m.agent.mockReset()
    expect(runs).toBe(2)
    expect(answers[0]).toContain('You asked for it in May.')
    expect(checkpoint).toMatchObject({ pendingTools: [] })
  })
  it('never saves half of an emoji, which the database refuses', async () => {
    const { db, rpc } = database()
    m.agent
      .mockResolvedValueOnce(
        decision([{ name: 'flow_detail', question: null, id: 'F1' }])
      )
      .mockResolvedValueOnce(decision())
    await runGrosTurn(db, id, {
      ai: vi.fn(),
      tools: {
        execute: async (tool) => ({
          tool,
          label: 'Flow',
          data: { subject: 'Big sale 😀'.slice(0, -1) }
        })
      }
    })
    const saved = JSON.stringify(rpc.mock.calls)
    expect(saved).toContain('Big sale �')
    expect(saved).not.toMatch(/\\ud[89a-f][0-9a-f]{2}/i)
  })
  it('does not dispatch any provider work when another worker owns the turn', async () => {
    const { db } = database(null)
    const execute = vi.fn()
    await runGrosTurn(db, id, { ai: vi.fn(), tools: { execute } })
    expect(m.agent).not.toHaveBeenCalled()
    expect(execute).not.toHaveBeenCalled()
  })
  it('does not repeat an analytics call whose previous outcome was lost', async () => {
    const tool = {
      name: 'analytics' as const,
      question: 'Orders in November',
      id: null
    }
    const checkpoint = {
      ...emptyCheckpoint(),
      steps: 1,
      analyticsCalls: 1,
      observations: [
        {
          tool,
          label: 'Klaviyo analytics',
          data: { error: 'Request outcome unknown' }
        }
      ]
    }
    const { db } = database({ ...turn, checkpoint })
    const execute = vi.fn()
    m.agent
      .mockResolvedValueOnce(decision([tool]))
      .mockResolvedValueOnce(
        decision([], 'The previous request could not be recovered.')
      )
    await runGrosTurn(db, id, { ai: vi.fn(), tools: { execute } })
    expect(execute).not.toHaveBeenCalled()
  })
  it('bounds metered native analytics questions within a turn', async () => {
    const tools = ['First question', 'Second question', 'Third question'].map(
      (question) => ({ name: 'analytics' as const, question, id: null })
    )
    const { db } = database()
    m.agent
      .mockResolvedValueOnce(decision(tools))
      .mockResolvedValueOnce(decision())
    const execute = vi.fn(async (tool) => ({
      tool,
      label: 'Klaviyo analytics',
      data: { answer: 'Result' }
    }))
    await runGrosTurn(db, id, { ai: vi.fn(), tools: { execute } })
    expect(execute).toHaveBeenCalledTimes(2)
  })
})
