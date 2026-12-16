// @vitest-environment node
import { it, expect, vi, afterEach } from 'vitest'
vi.mock('server-only', () => ({}))
import { estimateCloneAgent } from './clone-agent-estimate'
import { measuredSlotMapper } from './clone-plan-agents'
import { InMemoryMemoryStore } from '@/features/agents/memory'
afterEach(() => vi.unstubAllEnvs())
it('computes a real registered request ceiling without provider, ledger or persistent log calls', async () => {
  vi.stubEnv('AI_DEFAULT_PROVIDER', 'gemini')
  vi.stubEnv('GEMINI_API_KEY', 'synthetic-key')
  vi.stubEnv('GEMINI_PLAN_MODEL', 'gemini-3.8-flash')
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockRejectedValue(Error('network forbidden'))
  try {
    const result = await estimateCloneAgent(
      measuredSlotMapper,
      { data: { ANALYSIS: [] }, images: [] },
      {
        tenantId: '11111111-1111-4111-8111-111111111111',
        industry: null,
        callerKey: 'synthetic-preflight',
        memory: new InMemoryMemoryStore()
      }
    )
    expect(result.model).toBe('gemini-3.8-flash')
    expect(result.textBytes).toBeGreaterThan(1000)
    expect(result.estimateMicro).toBeGreaterThan(8000 * 7.5)
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
})
