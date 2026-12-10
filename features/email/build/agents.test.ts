// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const { runAi } = vi.hoisted(() => ({
  runAi: vi.fn(async () => ({ ok: false as const, code: 'cap_reached' }))
}))
vi.mock('@/features/ai/run', () => ({ runAi }))
import {
  agentCallMs,
  agentEnv,
  buildAgentsFor,
  emailAgentsOn,
  emailBuildBudgetGroup
} from './agents'

const db = { rpc: () => null, from: () => null } as never
const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv
const build = '00000000-0000-4000-8000-000000000811'
const tenant = '00000000-0000-4000-8000-000000000101'
beforeEach(() => vi.clearAllMocks())

describe('the agents switch for "Create email" (REL-AI part 2)', () => {
  it('is off unless the owner turns it on, even with a Gemini key', () => {
    expect(emailAgentsOn(env({}))).toBe(false)
    expect(emailAgentsOn(env({ EMAIL_BUILD_AGENTS: 'yes' }))).toBe(false)
    expect(emailAgentsOn(env({ EMAIL_BUILD_AGENTS: ' on ' }))).toBe(true)
    expect(buildAgentsFor(db, env({ GEMINI_API_KEY: 'k' }))).toBeNull()
    expect(buildAgentsFor(db, env({}))).toBeNull()
  })

  it('stays on the code path with the fake model, even when switched on', () => {
    expect(
      buildAgentsFor(
        db,
        env({
          EMAIL_BUILD_AGENTS: 'on',
          AI_DEFAULT_PROVIDER: 'fake',
          GEMINI_API_KEY: 'k'
        })
      )
    ).toBeNull()
  })

  it('gives the agents when switched on with a live model, each call capped', () => {
    const agents = buildAgentsFor(
      db,
      env({
        EMAIL_BUILD_AGENTS: 'on',
        GEMINI_API_KEY: 'k'
      })
    )
    expect(agents).not.toBeNull()
    expect(Object.keys(agents!).sort()).toEqual(['ai', 'log', 'memory'])
    expect(
      Number(
        agentEnv(env({ GEMINI_API_KEY: 'k', GEMINI_TIMEOUT_MS: '60000' }))
          .GEMINI_TIMEOUT_MS
      )
    ).toBeLessThanOrEqual(agentCallMs)
    // The second provider's calls are capped too (REL-PRV).
    const second = agentEnv(
      env({
        AI_V2_PROVIDER: 'openai',
        OPENAI_API_KEY: 'k',
        OPENAI_TIMEOUT_MS: '60000'
      })
    )
    expect(Number(second.OPENAI_TIMEOUT_MS)).toBeLessThanOrEqual(agentCallMs)
    expect(
      buildAgentsFor(
        db,
        env({
          EMAIL_BUILD_AGENTS: 'on',
          AI_V2_PROVIDER: 'openai',
          OPENAI_API_KEY: 'k'
        })
      )
    ).not.toBeNull()
  })

  it('sends every agent call through runAi with the capped timeout, on the workspace', async () => {
    const agents = buildAgentsFor(
      db,
      env({
        EMAIL_BUILD_AGENTS: 'on',
        GEMINI_API_KEY: 'k',
        GEMINI_TIMEOUT_MS: '60000'
      })
    )!
    await agents.ai({
      tenantId: '00000000-0000-4000-8000-000000000101',
      callerKey: `copywriter:email-build:${build}`,
      purpose: 'copy',
      request: { system: 's', user: 'u' } as never
    })
    const [call, opts] = runAi.mock.calls[0] as unknown as [
      { tenantId: string },
      { env: NodeJS.ProcessEnv }
    ]
    expect(call.tenantId).toBe('00000000-0000-4000-8000-000000000101')
    expect(call).toMatchObject({
      budgetGroup: { kind: 'reference-email', id: build }
    })
    expect(Number(opts.env.GEMINI_TIMEOUT_MS)).toBeLessThanOrEqual(agentCallMs)
  })

  it('uses one immutable build identity across planning, copy and nested studio critics', async () => {
    const agents = buildAgentsFor(
      db,
      env({ EMAIL_BUILD_AGENTS: 'on', GEMINI_API_KEY: 'k' })
    )!
    for (const [callerKey, purpose] of [
      [`section-planner:email-build:${build}:sections`, 'plan'],
      [`copywriter:email-build:${build}`, 'copy'],
      [`design-critic:email-build:${build}:section:2:round:3`, 'review']
    ] as const) {
      await agents.ai({
        tenantId: tenant,
        callerKey,
        purpose,
        budgetGroup: {
          kind: 'reference-email',
          id: '00000000-0000-4000-8000-000000000999'
        },
        request: {
          system: 's',
          user: 'u',
          maxOutputTokens: 4000,
          reasoningEffort: 'low'
        } as never
      })
    }
    expect(runAi).toHaveBeenCalledTimes(3)
    for (const [call] of runAi.mock.calls as unknown as [
      {
        budgetGroup: unknown
        request: { maxOutputTokens: number; reasoningEffort: string }
      }
    ][]) {
      expect(call.budgetGroup).toEqual({ kind: 'reference-email', id: build })
      expect(call.request).toMatchObject({
        maxOutputTokens: 4000,
        reasoningEffort: 'low'
      })
      expect(call.request).not.toHaveProperty('budgetGroup')
    }
  })

  it.each([
    'email-build:b1',
    'copywriter:unknown',
    'copywriter:email-build:00000000-0000-4000-8000-000000000811suffix',
    `email-build:${build}:email-build:${build}`
  ])(
    'fails closed before paid dispatch for unverifiable caller %s',
    async (callerKey) => {
      const agents = buildAgentsFor(
        db,
        env({ EMAIL_BUILD_AGENTS: 'on', GEMINI_API_KEY: 'k' })
      )!
      expect(
        await agents.ai({
          tenantId: tenant,
          callerKey,
          purpose: 'copy',
          request: { system: 's', user: 'u' } as never
        })
      ).toEqual({ ok: false, code: 'rejected_request' })
      expect(runAi).not.toHaveBeenCalled()
    }
  )

  it('requires the workspace before any build dispatch', async () => {
    const agents = buildAgentsFor(
      db,
      env({ EMAIL_BUILD_AGENTS: 'on', GEMINI_API_KEY: 'k' })
    )!
    expect(
      await agents.ai({
        tenantId: null,
        callerKey: `email-build:${build}`,
        purpose: 'copy',
        request: { system: 's', user: 'u' } as never
      })
    ).toEqual({ ok: false, code: 'rejected_request' })
    expect(runAi).not.toHaveBeenCalled()
    expect(emailBuildBudgetGroup(`email-build:${build}`)).toEqual({
      kind: 'reference-email',
      id: build
    })
  })
})
