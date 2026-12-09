import { describe, expect, it } from 'vitest'
import { optimizationOnlyPatch } from './optimization-agent'
import { applyPopupEdit } from './edit-agent'
import { parseContent } from './content'
const patch = {
  message: 'Try a clearer button.',
  values: { submitLabel: 'Join the list' },
  display: {},
  design: {},
  questions: null
}
describe('popup optimization boundaries', () => {
  it('cannot re-enable an owner-disabled teaser while optimizing timing', () => {
    const current = parseContent({ display: { teaser: false } }).content
    expect(
      optimizationOnlyPatch({ ...patch, display: { teaser: true } }, [
        'cta',
        'timing'
      ])
    ).toBe(false)
    expect(
      applyPopupEdit(
        current,
        { ...patch, display: { delaySeconds: 8 } },
        { photos: [], fonts: [] }
      )
    ).toMatchObject({
      content: { display: { teaser: false, delaySeconds: 8 } }
    })
  })
  it('allows only the selected areas and refuses editable-prompt scope expansion', () => {
    expect(optimizationOnlyPatch(patch, ['cta'])).toBe(true)
    expect(optimizationOnlyPatch(patch, ['headline'])).toBe(false)
    expect(
      optimizationOnlyPatch({ ...patch, values: { primary: '#112233' } }, [
        'image',
        'headline',
        'cta',
        'timing'
      ])
    ).toBe(false)
    expect(
      optimizationOnlyPatch({ ...patch, display: { include: [] } }, [
        'cta',
        'timing'
      ])
    ).toBe(false)
    expect(
      optimizationOnlyPatch({ ...patch, display: { delaySeconds: 12 } }, [
        'cta',
        'timing'
      ])
    ).toBe(true)
    expect(
      optimizationOnlyPatch({ ...patch, display: { mode: 'ai' } }, [
        'cta',
        'timing'
      ])
    ).toBe(false)
  })
  it('still enforces numeric bounds, real photos and offer rules', () => {
    const current = parseContent({}).content
    expect(
      applyPopupEdit(
        current,
        { ...patch, values: { image: 'https://invented.example/photo.jpg' } },
        { photos: [], fonts: [] }
      )
    ).toHaveProperty('error')
    expect(
      applyPopupEdit(
        current,
        { ...patch, display: { delaySeconds: 999 } },
        { photos: [], fonts: [] }
      )
    ).toHaveProperty('error')
    expect(
      applyPopupEdit(
        current,
        { ...patch, values: { submitLabel: 'Get 80% off' } },
        { photos: [], fonts: [] }
      )
    ).toHaveProperty('error')
  })
})
