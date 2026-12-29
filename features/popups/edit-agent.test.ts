import { describe, expect, it } from 'vitest'
import { parseContent } from './content'
import { applyPopupEdit } from './edit-agent'

const current = () =>
  parseContent({
    values: { heading: 'Join us', image: 'https://shop.example/product.png' },
    list: { id: 'REAL1', name: 'Newsletter', optIn: 'double' },
    offer: {
      mode: 'code',
      codeId: '00000000-0000-4000-8000-000000000010',
      code: 'JOIN10',
      percent: 10
    },
    origins: ['https://shop.example']
  }).content
const patch = (extra: Record<string, unknown> = {}) => ({
  message: 'Updated the selected step.',
  values: {},
  display: {},
  design: {},
  questions: null,
  ...extra
})

describe('popup AI edit boundary', () => {
  it('keeps a no-change answer identical to the existing draft', () => {
    const before = current()
    expect(
      applyPopupEdit(before, patch(), { photos: [], fonts: [] })
    ).toMatchObject({ content: before })
    expect(
      JSON.stringify(
        (
          applyPopupEdit(before, patch(), { photos: [], fonts: [] }) as {
            content: unknown
          }
        ).content
      )
    ).toBe(JSON.stringify(before))
  })
  it('names the control to open when only the owner can do it', () => {
    const assets = { photos: [], fonts: [] }
    expect(
      applyPopupEdit(current(), patch({ tool: 'offer' }), assets)
    ).toMatchObject({ tool: 'offer' })
    expect(
      applyPopupEdit(current(), patch({ tool: null }), assets)
    ).not.toHaveProperty('tool')
    expect(
      applyPopupEdit(current(), patch({ tool: 'publish' }), assets)
    ).toHaveProperty('error')
  })
  it('updates only the requested values and preserves the offer, list and origins', () => {
    const before = current()
    const result = applyPopupEdit(
      before,
      patch({
        values: { heading: 'Get 10% off' },
        display: { teaserPosition: 'bottom_right' },
        design: { 'radius.button': 2 }
      }),
      { photos: [], fonts: [] }
    )
    expect(result).toMatchObject({
      content: {
        values: { heading: 'Get 10% off' },
        offer: before.offer,
        list: before.list,
        origins: before.origins,
        display: { teaserPosition: 'bottom_right' },
        design: { 'radius.button': 2 }
      }
    })
    expect(before.values.heading).toBe('Join us')
  })
  it.each([
    'privacyUrl',
    'consentText',
    'smsConsentText',
    'offerValue',
    'offerSuffix',
    '__proto__'
  ])('refuses a protected or unknown slot: %s', (slot) => {
    expect(
      applyPopupEdit(current(), patch({ values: { [slot]: 'Changed' } }), {
        photos: [],
        fonts: []
      })
    ).toHaveProperty('error')
  })
  it('refuses invented discounts, images, fonts and unsupported settings', () => {
    for (const change of [
      { values: { heading: 'Get 80% off' } },
      { values: { image: 'https://unrelated.example/photo.png' } },
      { values: { headingFont: 'Invented' } },
      { display: { origins: ['https://other.example'] } },
      { design: { html: '<script>bad</script>' } }
    ])
      expect(
        applyPopupEdit(current(), patch(change), { photos: [], fonts: [] })
      ).toHaveProperty('error')
  })
  it('rejects malformed questions and invalid display rules without changing the draft', () => {
    for (const change of [
      { questions: [{ text: 'Invalid', options: ['One'] }] },
      { display: { delaySeconds: 999 } },
      { display: { teaserPosition: 'unknown' } }
    ])
      expect(
        applyPopupEdit(current(), patch(change), { photos: [], fonts: [] })
      ).toHaveProperty('error')
  })
  it('accepts a real library photo and supported font', () => {
    const photo = 'https://shop.example/new.png'
    expect(
      applyPopupEdit(
        current(),
        patch({ values: { image: photo, bodyFont: 'Brand Sans' } }),
        { photos: [photo], fonts: ['Brand Sans'] }
      )
    ).toMatchObject({
      content: { values: { image: photo, bodyFont: 'Brand Sans' } }
    })
  })
})
