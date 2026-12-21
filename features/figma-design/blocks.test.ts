// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { blocksDocument } from './blocks'
import { sampleBlocks, sampleBrand } from '@/features/email/blocks/samples'
import { partsOf } from '@/features/email/design-engine/blueprint'
import { blockTypes } from '@/features/email/blocks/catalog'
describe('locked planned copy to native Figma document', () => {
  it.each(blockTypes)('keeps all visible content for %s', (type) => {
    const block = sampleBlocks[type],
      bp = blocksDocument([block], sampleBrand)
    const values = bp.sections
      .flatMap((s) => partsOf(s.items))
      .flatMap((p) =>
        p.type === 'text'
          ? p.runs.map((r) => r.text)
          : p.type === 'button'
            ? [p.label]
            : []
      )
      .join('\n')
    function strings(v: unknown): string[] {
      if (typeof v === 'string') return [v]
      if (Array.isArray(v)) return v.flatMap(strings)
      if (v && typeof v === 'object')
        return Object.entries(v)
          .filter(
            ([k]) =>
              !['alt', 'url', 'href', 'image', 'picture', 'fonts'].includes(k)
          )
          .flatMap(([, v]) => strings(v))
      return []
    }
    if (type !== 'header_logo')
      for (const s of strings(block.content)) expect(values).toContain(s)
    expect(bp.sections).toHaveLength(1)
  })
  it('retains real delivery footer tags and rejects unknown block data', () => {
    const bp = blocksDocument([sampleBlocks.footer], sampleBrand)
    expect(JSON.stringify(bp)).toContain('unsubscribe')
    expect(() =>
      blocksDocument([{ type: 'invented', content: {} }], sampleBrand)
    ).toThrow('invalid_locked_block')
  })
})
