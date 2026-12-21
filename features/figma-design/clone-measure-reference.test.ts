// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import sharp from 'sharp'
import { blueprint, section } from '@/features/email/design-engine/fixtures'
import {
  measureCloneReference,
  verifyMeasuredReference,
  measurementOverlay
} from './clone-measure-reference'
import { imageDigest } from './clone-quality'
const bp = blueprint({
  margin: { top: 0, bottom: 0 },
  bottom: 0,
  sections: [section({ height: 100, items: [], bottom: 0 })]
})
const picture = (height: number, background = 'white') =>
  sharp({ create: { width: 600, height, channels: 3, background } })
    .png()
    .toBuffer()
describe('measurement source coverage and provenance', () => {
  it('measures the entire GROS source including an unmapped tail', async () => {
    const result = await measureCloneReference(
      { source: await picture(120), blueprint: bp },
      { ocr: vi.fn(async () => []) }
    )
    expect(result.sections.map((s) => s.id)).toEqual(['s1', 'unmapped-tail'])
    expect(result.sections.at(-1)?.box).toMatchObject({ y: 100, height: 20 })
    expect(result.geometryCertified).toBe(false)
    expect(result.warnings.join(' ')).toContain('20px')
  })
  it('verifies real source pixels before analysis and rejects a substituted PNG', async () => {
    const source = await picture(100),
      result = await measureCloneReference(
        { source, blueprint: bp },
        { ocr: async () => [] }
      )
    expect(
      (await verifyMeasuredReference(source, bp, result.sections))
        .geometryCertified
    ).toBe(true)
    result.sections[0].png = await picture(100, 'red')
    result.sections[0].measurement.source_digest = imageDigest(
      result.sections[0].png
    )
    await expect(
      verifyMeasuredReference(source, bp, result.sections)
    ).rejects.toThrow('not_from_source')
  })
  it('does not accept moved boxes or silently ignore regions', async () => {
    const source = await picture(100),
      result = await measureCloneReference(
        { source, blueprint: bp },
        { ocr: async () => [] }
      )
    await expect(verifyMeasuredReference(source, bp, [])).rejects.toThrow(
      'coverage'
    )
    result.sections[0].box.x++
    await expect(
      verifyMeasuredReference(source, bp, result.sections)
    ).rejects.toThrow('changed')
  })
  it('rejects reshaped images with the same decoded byte count and false measurement dimensions', async () => {
    const source = await picture(100),
      result = await measureCloneReference(
        { source, blueprint: bp },
        { ocr: async () => [] }
      ),
      s = result.sections[0]
    s.measurement.width = 300
    await expect(
      verifyMeasuredReference(source, bp, result.sections)
    ).rejects.toThrow('crop_geometry')
    s.measurement.width = 600
    s.png = await sharp({
      create: { width: 300, height: 200, channels: 3, background: 'white' }
    })
      .png()
      .toBuffer()
    s.measurement.source_digest = imageDigest(s.png)
    await expect(
      verifyMeasuredReference(source, bp, result.sections)
    ).rejects.toThrow('crop_geometry')
  })
  it('keeps overlays inert when semantic labels contain markup', async () => {
    const result = await measureCloneReference(
      { source: await picture(100), blueprint: bp },
      { ocr: async () => [] }
    )
    const s = result.sections[0]
    expect(
      measurementOverlay(s, {
        elements: s.measurement.elements.map((e) => ({
          id: e.id,
          role: '<script>bad</script>'
        }))
      })
    ).not.toContain('<script>bad</script>')
  })
})
