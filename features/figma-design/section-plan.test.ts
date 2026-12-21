// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { planExactSections, type SectionPlanState } from './section-plan'
import {
  blueprint,
  section,
  image
} from '@/features/email/design-engine/fixtures'
import type { ExactCloneInput } from './exact-clone'
const url = 'https://brand.example/product.png'
const input: ExactCloneInput = {
  reference: blueprint({
    sections: Array.from({ length: 8 }, (_, i) =>
      section({ ordinal: i + 1, items: [image({ src: url })] })
    )
  }),
  original: { mediaType: 'image/png', base64: 'verified-original' },
  workspace: {
    tenantId: '11111111-1111-4111-8111-111111111111',
    name: 'Example',
    site: 'https://brand.example',
    bookVersion: 1,
    book: '{}',
    colors: { ink: '#222222', paper: '#ffffff', accent: '#123456' },
    fonts: ['Inter'],
    logos: [],
    guidelines: []
  },
  archive: {
    tenantId: '11111111-1111-4111-8111-111111111111',
    name: 'Example',
    knowledge: {},
    assets: [
      {
        id: 'product',
        kind: 'product',
        label: 'Product',
        url,
        active: true,
        details: {}
      }
    ]
  },
  rules: {}
}
const plan = async (p: ExactCloneInput) => ({
  ...p.reference,
  artworks: p.reference.sections.map((_, i) => ({
    path: `s${i}.i0`,
    background: '#ffffff',
    layers: [
      {
        type: 'image' as const,
        x: 0,
        y: 0,
        width: 20,
        height: 20,
        rotation: 0,
        src: url,
        fit: 'FIT' as const
      }
    ]
  }))
})
describe('durable bounded section planning', () => {
  it('keeps the full order and remaps local paths without changing geometry', async () => {
    const save = vi.fn(async () => {}),
      calls = vi.fn(plan)
    const result = await planExactSections(input, {
      version: 'v1',
      plan: calls,
      save
    })
    expect(result.sections.map((s) => s.ordinal)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8
    ])
    expect(result.artworks?.map((a) => a.path)).toEqual(
      Array.from({ length: 8 }, (_, i) => `s${i}.i0`)
    )
    expect(calls).toHaveBeenCalledTimes(4)
    expect(
      calls.mock.calls.every(([p]) => p.reference.sections.length <= 2)
    ).toBe(true)
    expect(save).toHaveBeenCalledTimes(4)
  })
  it('checkpoints successful siblings after a failure and resumes without repeating them', async () => {
    let saved: SectionPlanState | undefined
    const save = async (s: SectionPlanState) => {
      saved = structuredClone(s)
    }
    const failed = vi.fn(async (p: ExactCloneInput, index: number) => {
      if (index === 1) throw Error('provider_timeout')
      return plan(p)
    })
    await expect(
      planExactSections(input, { version: 'v1', plan: failed, save })
    ).rejects.toThrow('provider_timeout')
    expect(failed).toHaveBeenCalledTimes(3)
    expect(saved?.documents.map(Boolean)).toEqual([true, false, true, false])
    const resumed = vi.fn((p: ExactCloneInput, index: number) => {
      expect(index).toBeGreaterThanOrEqual(0)
      return plan(p)
    })
    await planExactSections(input, {
      version: 'v1',
      previous: saved,
      plan: resumed,
      save
    })
    expect(resumed.mock.calls.map(([, i]) => i)).toEqual([1, 3])
  })
  it('refuses changed geometry in cached groups and invalidates changed original evidence', async () => {
    let saved: SectionPlanState | undefined
    const save = async (s: SectionPlanState) => {
      saved = structuredClone(s)
    }
    await planExactSections(input, { version: 'v1', plan, save })
    const corrupt = structuredClone(saved!)
    corrupt.documents[0]!.sections[0].height += 30
    const next = vi.fn(plan)
    await expect(
      planExactSections(input, {
        version: 'v1',
        previous: corrupt,
        plan: next,
        save
      })
    ).rejects.toThrow('geometry')
    expect(next).not.toHaveBeenCalled()
    await planExactSections(
      { ...input, original: { ...input.original, base64: 'changed-original' } },
      { version: 'v1', previous: saved, plan: next, save }
    )
    expect(next).toHaveBeenCalledTimes(4)
  })
})
