import { describe, expect, it } from 'vitest'
import { generateContent, resetChanges, type BrandInputs } from './brand-values'
import { publishBlockers } from './build'
import { compileTemplate, suggestSchema } from './compile'
import { cleanOrigin, parseContent } from './content'
import { nineCardCss, nineCardHtml } from './samples/nine-card'
import { cleanSlotValues, safeImageUrl, safeLinkUrl } from './slots'

const template = (() => {
  const first = compileTemplate({ html: nineCardHtml, css: nineCardCss })
  return compileTemplate({
    html: nineCardHtml,
    css: nineCardCss,
    schema: suggestSchema(first.compiled)
  }).compiled
})()

const fieldCo: BrandInputs = {
  brandName: 'Field & Co',
  domain: 'fieldco.example.com',
  logo: 'https://cdn.example.com/field/logo.png',
  colors: ['#f4f1ea', '#1f5130', '#111111'],
  fonts: [
    {
      family: 'Fraunces',
      roles: ['heading'],
      faces: [
        {
          family: 'Fraunces',
          url: 'https://cdn.example.com/f.woff2',
          weight: 700,
          italic: false
        }
      ]
    },
    { family: 'Inter', roles: ['body'], faces: [] }
  ],
  photos: [
    {
      url: 'https://cdn.example.com/field/shirt.jpg',
      kind: 'product',
      check: {
        hasText: false,
        textCoverage: 0,
        type: 'product',
        hasBadgesOrArrows: false,
        hasWatermark: false,
        focalX: 0.5,
        focalY: 0.5
      }
    },
    {
      url: 'https://cdn.example.com/field/walk.jpg',
      kind: 'lifestyle',
      check: {
        hasText: false,
        textCoverage: 0,
        type: 'lifestyle',
        hasBadgesOrArrows: false,
        hasWatermark: false,
        focalX: 0.5,
        focalY: 0.4
      }
    }
  ],
  codes: [
    {
      id: '00000000-0000-4000-8000-00000000c015',
      code: 'WELCOME15',
      percent: 15
    },
    {
      id: '00000000-0000-4000-8000-00000000c010',
      code: 'WELCOME10',
      percent: 10
    }
  ],
  maxDiscountPercent: 15,
  lists: [
    { id: 'VIP', name: 'VIP customers', optIn: 'single' },
    { id: 'NEWS', name: 'Newsletter', optIn: 'double' }
  ]
}

const vase: BrandInputs = {
  brandName: 'Quiet Vase',
  domain: null,
  logo: null,
  colors: [],
  fonts: [],
  photos: [],
  codes: [],
  maxDiscountPercent: null,
  lists: []
}

describe('generating a brand popup from stored brand data', () => {
  it('picks no list for the owner when not every list was read', () => {
    const made = generateContent(template, { ...fieldCo, listsPartial: true })
    expect(made.content.list).toBeNull()
  })

  const a = generateContent(template, fieldCo)
  const b = generateContent(template, vase)

  it('uses the brand’s own colours, fonts, logo, photo, list and website', () => {
    expect(a.content.values.primary).toBe('#1f5130')
    expect(a.content.values.onPrimary).toBe('#ffffff')
    expect(a.content.values.headingFont).toBe('Fraunces')
    expect(a.content.values.bodyFont).toBe('Inter')
    expect(a.content.values.logo).toBe('https://cdn.example.com/field/logo.png')
    expect(a.content.values.image).toBe(
      'https://cdn.example.com/field/walk.jpg'
    )
    expect(a.content.list).toEqual({
      id: 'NEWS',
      name: 'Newsletter',
      optIn: 'double'
    })
    expect(a.content.origins).toEqual(['https://fieldco.example.com'])
    expect(a.content.values.consentText).toContain('Field & Co')
    expect(a.content.sources.primary).toBe('brand_kit')
    expect(a.content.sources.logo).toBe('brand_logo')
  })

  it('picks the most modest approved code, never a new one', () => {
    expect(a.content.offer).toEqual({
      mode: 'code',
      codeId: '00000000-0000-4000-8000-00000000c010',
      code: 'WELCOME10',
      percent: 10
    })
    expect(b.content.offer).toEqual({ mode: 'none' })
    expect(b.missing.map((m) => m.field)).toContain('offer')
  })

  it('names what is missing, with where to fix it, and falls back safely', () => {
    expect(b.missing.map((m) => m.field)).toEqual(
      expect.arrayContaining([
        'primary',
        'logo',
        'image',
        'offer',
        'list',
        'origins',
        'privacyUrl'
      ])
    )
    expect(b.content.values.logo).toBe('')
    expect(b.content.values.primary).toMatch(/^#[0-9a-f]{6}$/)
    for (const m of b.missing) expect(m.fix.href).toBeTruthy()
  })

  it('keeps two brands independent', () => {
    expect(a.content.values.primary).not.toBe(b.content.values.primary)
    expect(JSON.stringify(b.content)).not.toContain('Field')
    expect(JSON.stringify(a.content)).not.toContain('Quiet Vase')
  })

  it('lists the changes a reset would make before it makes them', () => {
    const edited = {
      ...a.content,
      values: {
        ...a.content.values,
        heading: 'My own words',
        primary: '#000000'
      }
    }
    expect(resetChanges(edited, a.content)).toEqual(
      expect.arrayContaining(['heading', 'primary'])
    )
  })
})

describe('publishing rules', () => {
  const ready = generateContent(template, fieldCo).content
  ready.values.privacyUrl = 'https://fieldco.example.com/privacy'
  const approved = new Set(['00000000-0000-4000-8000-00000000c010'])

  it('lets a complete popup with an approved code publish', () => {
    expect(publishBlockers(template, ready, approved)).toEqual([])
  })

  it('blocks a discount claim without an approved offer', () => {
    const none = { ...ready, offer: { mode: 'none' as const } }
    expect(
      publishBlockers(template, none, approved).map((b) => b.field)
    ).toEqual(['offer'])
    expect(
      publishBlockers(template, ready, new Set()).map((b) => b.field)
    ).toEqual(['offer'])
  })

  it('needs a website, a list, a privacy link and consent words; SMS needs its own', () => {
    const empty = {
      ...ready,
      origins: [],
      list: null,
      sms: { enabled: true },
      values: {
        ...ready.values,
        privacyUrl: '',
        consentText: '',
        smsConsentText: ''
      }
    }
    expect(
      publishBlockers(template, empty, approved).map((b) => b.field)
    ).toEqual([
      'origins',
      'list',
      'privacyUrl',
      'consentText',
      'smsConsentText'
    ])
  })
})

describe('owner edits are cleaned', () => {
  it('keeps only safe colours, pictures and links', () => {
    const { values, problems } = cleanSlotValues({
      primary: 'red; background:url(x)',
      logo: 'javascript:alert(1)',
      image: 'http://plain.example.com/a.png',
      privacyUrl: 'javascript:alert(1)',
      heading: '  Hello  '
    })
    expect(values.primary).toMatch(/^#[0-9a-f]{6}$/)
    expect(values.logo).toBe('')
    expect(values.image).toBe('')
    expect(values.privacyUrl).toBe('')
    expect(values.heading).toBe('Hello')
    expect(problems.map((p) => p.slot)).toEqual(
      expect.arrayContaining(['primary', 'logo', 'image', 'privacyUrl'])
    )
    expect(safeImageUrl('https://cdn.example.com/a b.png')).toBeNull()
    expect(safeImageUrl('https://cdn.example.com/a.png")')).toBeNull()
    expect(safeLinkUrl('/policies/privacy')).toBe('/policies/privacy')
    expect(safeLinkUrl('//evil.example.com')).toBeNull()
  })

  it('accepts only real storefront addresses', () => {
    expect(cleanOrigin('https://shop.example.com/')).toBe(
      'https://shop.example.com'
    )
    expect(cleanOrigin('http://localhost:4100')).toBe('http://localhost:4100')
    expect(cleanOrigin('http://shop.example.com')).toBeNull()
    expect(cleanOrigin('https://shop.example.com/page')).toBeNull()
    expect(cleanOrigin('https://user:pw@shop.example.com')).toBeNull()
    expect(cleanOrigin('javascript:alert(1)')).toBeNull()
  })

  it('reads stored content without throwing and reports what it dropped', () => {
    const { content, problems } = parseContent({
      offer: { mode: 'code', code: 'X' },
      origins: ['nope', 'https://shop.example.com', 'https://shop.example.com'],
      display: { delaySeconds: 9999 },
      list: { id: 'bad id!', name: 'x', optIn: 'single' }
    })
    expect(content.offer).toEqual({ mode: 'none' })
    expect(content.origins).toEqual(['https://shop.example.com'])
    expect(content.display.delaySeconds).toBe(5)
    expect(content.list).toBeNull()
    expect(problems.map((p) => p.field)).toEqual(
      expect.arrayContaining(['offer', 'origins', 'display', 'list'])
    )
  })
})
