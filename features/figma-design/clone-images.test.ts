// @vitest-environment node
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { blueprint, section } from '@/features/email/design-engine/fixtures'
import {
  compareSectionImages,
  referenceRegions,
  sliceReference
} from './clone-images'
const png = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer()
describe('real-render baseline images', () => {
  it('includes header and footer in continuous source coverage', async () => {
    const bp = blueprint({
      margin: { top: 30, bottom: 70 },
      bottom: 10,
      sections: [section({ height: 100, gapBefore: 5 })]
    })
    const plan = referenceRegions(bp)
    expect(plan.height).toBe(215)
    const crops = await sliceReference(await png(600, 215, '#ffffff'), bp)
    expect(crops.map((c) => c.sectionId)).toEqual(['header', 's1', 'footer'])
    expect(crops.map((c) => c.box.y)).toEqual([0, 30, 135])
  })
  it('rejects a different source height instead of stretching away missing content', async () => {
    await expect(
      sliceReference(
        await png(600, 220, '#ffffff'),
        blueprint({ sections: [section({ height: 100 })] })
      )
    ).rejects.toThrow('height_mismatch')
  })
  it('scores actual identical pixels and detects changed pixels', async () => {
    const a = await png(600, 100, '#ffffff'),
      b = await png(600, 100, '#111111')
    expect(
      (
        await compareSectionImages({
          reference: a,
          rendered: a,
          width: 600,
          masks: []
        })
      ).maskedSsim
    ).toBeCloseTo(1)
    expect(
      (
        await compareSectionImages({
          reference: a,
          rendered: b,
          width: 600,
          masks: []
        })
      ).maskedSsim
    ).toBeLessThan(0.85)
  })
  it('reports full masking rather than treating its score as sufficient evidence', async () => {
    const result = await compareSectionImages({
      reference: await png(600, 100, '#ffffff'),
      rendered: await png(600, 100, '#111111'),
      width: 600,
      masks: [{ x: 0, y: 0, width: 600, height: 100 }]
    })
    expect(result.maskedSsim).toBeCloseTo(1)
    expect(result.maskShare).toBe(1)
  })
  it('refuses invalid masks and output dimension changes', async () => {
    const a = await png(600, 100, '#ffffff')
    await expect(
      compareSectionImages({
        reference: a,
        rendered: a,
        width: 600,
        masks: [{ x: 599, y: 0, width: 30, height: 100 }]
      })
    ).rejects.toThrow('mask_outside')
    await expect(
      compareSectionImages({
        reference: a,
        rendered: await png(600, 90, '#ffffff'),
        width: 600,
        masks: []
      })
    ).rejects.toThrow('geometry_mismatch')
  })
})
