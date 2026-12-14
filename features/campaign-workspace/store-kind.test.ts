// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  findings: vi.fn(),
  corrections: vi.fn(),
  synthetic: false as boolean | null
}))
vi.mock('@/features/onboarding/findings', () => ({
  listFindings: mocks.findings
}))
vi.mock('@/features/onboarding/brand-book-corrections', () => ({
  listCorrections: mocks.corrections
}))
vi.mock('@/features/onboarding/store-source', () => ({
  correctedIndustry: (f: { statement: string }[]) =>
    f.some((x) => /hoodie|dress/.test(x.statement)) ? 'apparel' : 'skincare'
}))
import { readStoreKind } from './store-kind'

const db = () =>
  ({
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({
          data:
            mocks.synthetic === null ? null : { synthetic: mocks.synthetic },
          error: null
        })
      }
      return q
    }
  }) as never

beforeEach(() => {
  mocks.synthetic = false
  mocks.corrections.mockResolvedValue([])
})

describe('the store’s kind', () => {
  it('reads a streetwear label from its own words', async () => {
    mocks.findings.mockResolvedValue([
      { statement: 'Sells streetwear hoodies in weekly drops', pass: 'model' }
    ])
    expect(await readStoreKind(db(), 't')).toEqual({
      industry: 'apparel',
      style: 'streetwear'
    })
  })

  it('never lets the sample run decide for a real store', async () => {
    mocks.findings.mockResolvedValue([
      { statement: 'Sells streetwear hoodies', pass: 'sample' }
    ])
    expect(await readStoreKind(db(), 't')).toEqual({
      industry: null,
      style: 'general'
    })
    mocks.synthetic = true
    expect((await readStoreKind(db(), 't')).style).toBe('streetwear')
  })

  it('falls back to other stores when the read fails', async () => {
    mocks.findings.mockRejectedValue(new Error('down'))
    expect(await readStoreKind(db(), 't')).toEqual({
      industry: null,
      style: 'general'
    })
  })
})
