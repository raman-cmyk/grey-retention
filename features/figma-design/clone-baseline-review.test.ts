// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { InMemoryRunLog } from '@/features/agents/runtime'
import {
  reviewBaselineSection,
  reviewBaselineWhole
} from './clone-baseline-review'
const section = {
  section_index: 0,
  first_impression: 'Same layout',
  detail_checklist: [
    { detail: 'Square CTA', status: 'PRESENT', evidence: 'Corners are square' }
  ],
  verdict: 'PASS',
  defects: [],
  expected_differences_seen: ['Own logo']
}
const input = {
  section_index: 0,
  images: [{ mediaType: 'image/png' as const, base64: 'aW1hZ2U=' }],
  evidence: { SSIM: 0.9 },
  distinctive_details: ['Square CTA']
}
function context(
  output: unknown,
  provider: 'gemini' | 'fake' | 'openai' = 'gemini'
) {
  return {
    tenantId: null,
    industry: null,
    callerKey: 'test',
    memory: { rulesFor: async () => [], brandBook: async () => null },
    log: new InMemoryRunLog(),
    ai: vi.fn(async () => ({
      ok: true as const,
      content: output,
      provider,
      model: 'test',
      costMicro: 1,
      inputTokens: 1,
      outputTokens: 1,
      settled: true
    }))
  }
}
describe('Phase 1 independent reviewer contracts', () => {
  it('uses the actual registered runtime and validates target JSON', async () => {
    const ctx = context(section),
      r = await reviewBaselineSection(input, ctx)
    expect(r.verdict).toBe('PASS')
    expect(ctx.ai.mock.calls).toHaveLength(1)
    expect(ctx.log.entries[0].agent).toBe(
      'figma-clone-baseline-section-reviewer'
    )
  })
  it.each(['fake', 'openai'] as const)(
    'rejects a %s verdict as real Gemini evidence',
    async (provider) =>
      await expect(
        reviewBaselineSection(input, context(section, provider))
      ).rejects.toThrow('requires_gemini')
  )
  it('rejects missing detail coverage', async () =>
    await expect(
      reviewBaselineSection(
        input,
        context({ ...section, detail_checklist: [] })
      )
    ).rejects.toThrow('coverage'))
  it('rejects contradictory PASS with a missing detail', async () =>
    await expect(
      reviewBaselineSection(
        input,
        context({
          ...section,
          detail_checklist: [
            { ...section.detail_checklist[0], status: 'MISSING' }
          ]
        })
      )
    ).rejects.toThrow('contradictory'))
  it('rejects whole-email issues pointing to unknown sections', async () =>
    await expect(
      reviewBaselineWhole(
        { images: input.images, section_indices: [0] },
        context({
          same_design: 'NO',
          verdict: 'FAIL',
          issues: [
            { section_index: 99, issue: 'Missing band', severity: 'major' }
          ]
        })
      )
    ).rejects.toThrow('unknown_section'))
  it('rejects a whole-email PASS that says the design differs', async () =>
    await expect(
      reviewBaselineWhole(
        { images: input.images, section_indices: [0] },
        context({ same_design: 'NO', verdict: 'PASS', issues: [] })
      )
    ).rejects.toThrow('contradictory'))
})
