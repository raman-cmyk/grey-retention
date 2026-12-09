import { describe, expect, it } from 'vitest'
import {
  generateContent,
  prefillPrivacy,
  type BrandInputs
} from './brand-values'
import { compileTemplate } from './compile'
import { parseContent } from './content'
import { nineCardCss, nineCardHtml } from './samples/nine-card'

const known = 'https://store.example/policies/privacy-policy'
const template = compileTemplate({
  html: nineCardHtml,
  css: nineCardCss
}).compiled
const brand: BrandInputs = {
  brandName: 'Our Store',
  domain: 'store.example',
  logo: null,
  colors: [],
  fonts: [],
  photos: [],
  codes: [],
  maxDiscountPercent: null,
  lists: []
}

describe('known privacy links in new popup drafts', () => {
  it('prefills the link with its source and removes the missing-link request', () => {
    const draft = generateContent(template, { ...brand, privacyUrl: known })
    expect(draft.content.values.privacyUrl).toBe(known)
    expect(draft.content.sources.privacyUrl).toBe('site_privacy')
    expect(draft.missing.some((m) => m.field === 'privacyUrl')).toBe(false)
  })

  it.each([
    undefined,
    null,
    '',
    'javascript:alert(1)',
    'http://store.example/privacy'
  ])('keeps an unknown or unsafe link as missing: %s', (privacyUrl) => {
    const draft = generateContent(template, { ...brand, privacyUrl })
    expect(draft.content.values.privacyUrl).toBe('')
    expect(draft.content.sources.privacyUrl).not.toBe('site_privacy')
    expect(draft.missing.some((m) => m.field === 'privacyUrl')).toBe(true)
  })
})

describe('known privacy links in existing popup drafts', () => {
  it('fills an untouched blank without mutating the saved content', () => {
    const saved = parseContent({ values: {} }).content
    const next = prefillPrivacy(saved, known)
    expect(next).not.toBe(saved)
    expect(next.values.privacyUrl).toBe(known)
    expect(next.sources.privacyUrl).toBe('site_privacy')
    expect(saved.values.privacyUrl).toBe('')
    expect(saved.sources.privacyUrl).toBeUndefined()
  })

  it('preserves the owner’s existing URL', () => {
    const saved = parseContent({
      values: { privacyUrl: 'https://store.example/legal/data' },
      sources: { privacyUrl: 'owner' }
    }).content
    expect(prefillPrivacy(saved, known)).toBe(saved)
  })

  it('preserves an empty URL that the owner deliberately cleared', () => {
    const saved = parseContent({
      values: {},
      sources: { privacyUrl: 'owner' }
    }).content
    expect(prefillPrivacy(saved, known)).toBe(saved)
  })

  it('preserves an existing automatically captured URL', () => {
    const saved = parseContent({
      values: { privacyUrl: known },
      sources: { privacyUrl: 'site_privacy' }
    }).content
    expect(prefillPrivacy(saved, 'https://store.example/new-policy')).toBe(
      saved
    )
  })

  it.each([
    undefined,
    null,
    '',
    'javascript:alert(1)',
    '//other.example/privacy',
    'http://store.example/privacy'
  ])('leaves the content unchanged when no safe link is known: %s', (url) => {
    const saved = parseContent({ values: {} }).content
    expect(prefillPrivacy(saved, url)).toBe(saved)
  })
})
