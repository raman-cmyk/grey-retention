// @vitest-environment node
import { it, expect, vi, afterEach } from 'vitest'
vi.mock('server-only', () => ({}))
import { estimateCloneAgent } from './clone-agent-estimate'
import { measuredSlotMapper } from './clone-plan-agents'
import { InMemoryMemoryStore } from '@/features/agents/memory'
import sharp from 'sharp'
import { cloneVisualReviewer } from './clone-review-agents'
import { metric } from './clone-fixtures'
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
    expect(result.promptBytes).toBeGreaterThan(1000)
    expect(result.estimateMicro).toBeGreaterThan(8000 * 7.5)
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
})
it('preflights decoded independent-family vision through the rejecting ledger without dispatch', async () => {
  // An explicit `fake` here wins over the pinned provider, and Claude sessions set it.
  vi.stubEnv('AI_DEFAULT_PROVIDER', '')
  vi.stubEnv('OPENAI_API_KEY', 'synthetic-key')
  vi.stubEnv('OPENAI_REVIEW_MODEL', 'gpt-6.1-terra')
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockRejectedValue(Error('network forbidden'))
  try {
    const png = await sharp({
        create: { width: 600, height: 200, channels: 3, background: 'white' }
      })
        .png()
        .toBuffer(),
      image = {
        mediaType: 'image/png' as const,
        base64: png.toString('base64')
      },
      result = await estimateCloneAgent(
        cloneVisualReviewer,
        {
          sectionId: 's1',
          images: [image, image, image, image],
          metrics: metric(),
          distinctiveDetails: ['Measured CTA'],
          gaps: []
        },
        {
          tenantId: '11111111-1111-4111-8111-111111111111',
          industry: null,
          callerKey: 'synthetic-review-preflight',
          memory: new InMemoryMemoryStore()
        },
        'openai'
      )
    expect(result.model).toBe('gpt-6.1-terra')
    expect(result.images).toBe(4)
    expect(result.estimateMicro).toBeGreaterThan(0)
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
})
