import { describe, expect, it } from 'vitest'
import { generateContent } from './brand-values'
import { compileTemplate, suggestSchema } from './compile'
import { parseContent, type PopupContent } from './content'
import {
  autoFill,
  canGoLive,
  readyChecklist,
  showsOnWords,
  welcomeItem,
  type ReadyInputs
} from './ready'
import { nineCardCss, nineCardHtml } from './samples/nine-card'

const first = compileTemplate({ html: nineCardHtml, css: nineCardCss })
const game = compileTemplate({
  html: nineCardHtml,
  css: nineCardCss,
  schema: suggestSchema(first.compiled)
}).compiled
const plain = compileTemplate({ html: '<h2>Welcome</h2>', css: '' }).compiled

const codes = [
  {
    id: '00000000-0000-4000-8000-00000000c010',
    code: 'WELCOME10',
    percent: 10
  },
  { id: '00000000-0000-4000-8000-00000000c020', code: 'WELCOME20', percent: 20 }
]
const lists = [
  { id: 'LstVip', name: 'VIP early access', optIn: 'single' as const },
  { id: 'LstNews', name: 'Newsletter', optIn: 'double' as const }
]
const clean = {
  hasText: false,
  textCoverage: 0,
  type: 'lifestyle' as const,
  hasBadgesOrArrows: false,
  hasWatermark: false,
  focalX: 50,
  focalY: 50
}

const brandContent = (template = game) =>
  generateContent(
    template,
    {
      brandName: 'Sample Store',
      domain: 'shop.example.com',
      privacyUrl: 'https://shop.example.com/policies/privacy-policy',
      logo: null,
      colors: ['#2f5d46'],
      fonts: [],
      photos: [
        {
          url: 'https://cdn.example.com/photo.jpg',
          kind: 'lifestyle',
          check: clean
        }
      ],
      codes,
      maxDiscountPercent: 20,
      lists
    },
    { codeChoice: 'best' }
  ).content

const input = (extra: Partial<ReadyInputs> = {}): ReadyInputs => ({
  popupId: '00000000-0000-4000-8000-000000000010',
  template: game,
  content: brandContent(),
  codes,
  maxDiscountPercent: 20,
  lists,
  listsAreSample: false,
  listsError: null,
  domain: 'shop.example.com',
  privacyUrl: 'https://shop.example.com/policies/privacy-policy',
  photos: [{ url: 'https://cdn.example.com/photo.jpg', check: clean }],
  ...extra
})

const byId = (items: ReturnType<typeof readyChecklist>) =>
  Object.fromEntries(items.map((i) => [i.id, i]))

describe('Ready to go live: what GROS set up (POP-AUTO-101)', () => {
  it('shows each set-up item with a plain value and a ✓', () => {
    const items = byId(readyChecklist(input()))
    expect(items.offer).toMatchObject({
      label: 'Offer',
      value: '20% off (WELCOME20)',
      state: 'ok'
    })
    expect(items.list).toMatchObject({
      label: 'Sign-ups go to',
      value: 'Newsletter',
      state: 'ok'
    })
    expect(items.shows).toMatchObject({
      value: 'shop.example.com, not on cart, checkout or account pages',
      state: 'ok'
    })
    expect(items.photo).toMatchObject({
      label: 'Photo has no text',
      state: 'ok'
    })
    expect(items.privacy).toMatchObject({
      value: 'shop.example.com/policies/privacy-policy',
      state: 'ok'
    })
    expect(items.fits!.state).toBe('checking')
    // The code is sent by email (the owner's default): the welcome email matters.
    expect(items.welcome!.state).toBe('note')
    expect(canGoLive(Object.values(items))).toBe(true)
  })

  it('asks for exactly one thing when the style shows a discount and there is no code', () => {
    const items = readyChecklist(
      input({
        codes: [],
        content: { ...brandContent(), offer: { mode: 'none' } }
      })
    )
    const fixes = items.filter((i) => i.state === 'fix')
    expect(fixes).toHaveLength(1)
    expect(fixes[0]).toMatchObject({
      id: 'offer',
      fix: { label: 'Add a discount code', href: '/settings' }
    })
    expect(canGoLive(items)).toBe(false)
  })

  it('a style with no discount needs no code', () => {
    const items = byId(
      readyChecklist(
        input({
          template: plain,
          codes: [],
          content: { ...brandContent(plain), offer: { mode: 'none' } }
        })
      )
    )
    expect(items.offer).toMatchObject({
      value: 'No discount: a simple sign-up',
      state: 'ok'
    })
    expect(items.welcome).toBeUndefined()
  })

  it('sends Klaviyo set-up to Connections while the lists are samples or unreadable', () => {
    const sample = byId(readyChecklist(input({ listsAreSample: true })))
    expect(sample.list).toMatchObject({
      state: 'fix',
      fix: { label: 'Connect Klaviyo', href: '/connections' }
    })
    const broken = byId(
      readyChecklist(
        input({
          listsError: 'Your Klaviyo key no longer works. Connect Klaviyo again.'
        })
      )
    )
    expect(broken.list!.value).toMatch(/key no longer works/)
  })

  it('flags a photo with words on it, and a missing privacy link, each with one fix', () => {
    const items = byId(
      readyChecklist(
        input({
          privacyUrl: null,
          content: {
            ...brandContent(),
            values: { ...brandContent().values, privacyUrl: '' }
          },
          photos: [
            {
              url: 'https://cdn.example.com/photo.jpg',
              check: { ...clean, hasText: true, textCoverage: 0.2 }
            }
          ]
        })
      )
    )
    expect(items.photo).toMatchObject({
      state: 'fix',
      fix: { label: 'Choose another photo' }
    })
    expect(items.privacy).toMatchObject({
      state: 'fix',
      fix: { label: 'Add your privacy link' }
    })
  })
})

describe('autoFill: what GROS fills by itself, never what the owner chose', () => {
  it('replaces a code that is no longer approved with the best approved one', () => {
    const content: PopupContent = {
      ...brandContent(),
      offer: {
        mode: 'code',
        codeId: '00000000-0000-4000-8000-00000000dead',
        code: 'GONE',
        percent: 15
      }
    }
    const fill = autoFill(input({ content }))
    expect(fill.content.offer).toMatchObject({ code: 'WELCOME20' })
    expect(fill.changed).toContain('offer')
  })

  it('keeps the owner’s own approved code, list and website', () => {
    const content: PopupContent = {
      ...brandContent(),
      offer: {
        mode: 'code',
        codeId: codes[0]!.id,
        code: codes[0]!.code,
        percent: 10
      },
      list: lists[0]!,
      origins: ['https://other.example.com']
    }
    const fill = autoFill(input({ content }))
    expect(fill.changed).toEqual([])
    expect(fill.content).toBe(content)
  })

  it('picks the main list, or plans a new "Popup sign-ups" list when none fits', () => {
    const none = { ...brandContent(), list: null }
    expect(autoFill(input({ content: none })).content.list?.id).toBe('LstNews')
    const fill = autoFill(
      input({
        content: none,
        lists: [{ id: 'LstVip', name: 'VIP early access', optIn: 'single' }]
      })
    )
    expect(fill.createList).toBe(true)
    expect(
      byId(readyChecklist(input({ content: none, lists: [lists[0]!] }))).list!
        .value
    ).toMatch(/Popup sign-ups/)
    // Sample lists never lead to a new list in a real account.
    expect(
      autoFill(input({ content: none, listsAreSample: true })).createList
    ).toBe(false)
  })

  it('fills the website and the privacy link when they are blank', () => {
    const blank = parseContent({}).content
    const fill = autoFill(input({ template: plain, content: blank, codes: [] }))
    expect(fill.content.origins).toEqual(['https://shop.example.com'])
    expect(fill.content.values.privacyUrl).toBe(
      'https://shop.example.com/policies/privacy-policy'
    )
    expect(fill.changed).toEqual(
      expect.arrayContaining(['origins', 'privacyUrl'])
    )
  })
})

describe('Shows on', () => {
  it('names the websites and the pages it never shows on', () => {
    const content = parseContent({
      origins: ['https://a.example.com', 'https://b.example.com'],
      display: { exclude: ['/cart*', '/checkout*', '/account*'] }
    }).content
    expect(showsOnWords(content)).toBe(
      'a.example.com, b.example.com, not on cart, checkout or account pages'
    )
  })
})

describe('preflight and welcome email lines (POP-AUTO-102)', () => {
  it('flags a photo, logo or privacy link that does not load, and notes a font fallback', () => {
    const items = byId(
      readyChecklist(
        input({
          preflight: {
            image: 'broken',
            logo: 'broken',
            fonts: 'fallback',
            privacy: 'broken'
          }
        })
      )
    )
    expect(items.photo).toMatchObject({
      state: 'fix',
      value: 'This photo does not load'
    })
    expect(items.logo).toMatchObject({
      state: 'fix',
      fix: { label: 'Add your logo', href: '/brand/assets' }
    })
    expect(items.privacy).toMatchObject({ state: 'fix' })
    expect(items.privacy!.value).toMatch(/does not open/)
    expect(items.fonts).toMatchObject({ state: 'note' })
  })

  it('says where the welcome email stands, never as a stop', () => {
    const live = welcomeItem({
      state: 'live',
      name: 'GROS · Popup welcome (A)',
      flowId: 'F'
    })
    expect(live).toMatchObject({ state: 'ok' })
    expect(live.value).toMatch(/Check your inbox/)
    expect(
      welcomeItem({
        state: 'draft',
        name: 'GROS · Popup welcome (A)',
        flowId: 'F'
      })
    ).toMatchObject({ state: 'note', action: 'turn_on_welcome' })
    expect(
      welcomeItem({
        state: 'off',
        name: 'GROS · Popup welcome (A)',
        flowId: 'F'
      })
    ).toMatchObject({ state: 'note', action: 'turn_on_welcome' })
    const other = welcomeItem({ state: 'other', name: 'Welcome', live: true })
    expect(other.value).toBe(
      'Your list’s own email (“Welcome”) may not send this code, so the popup shows the code on screen.'
    )
    expect(other.action).toBeUndefined()
    expect(
      welcomeItem({ state: 'other', name: 'Welcome', live: false }).action
    ).toBe('make_welcome')
    expect(welcomeItem({ state: 'missing' })).toMatchObject({
      state: 'note',
      action: 'make_welcome'
    })
    expect(
      welcomeItem({ state: 'needs_update', oldCode: 'OLD10' })
    ).toMatchObject({ state: 'note', action: 'make_welcome' })
    expect(
      welcomeItem({ state: 'needs_update', oldCode: 'OLD10' }).value
    ).toMatch(/sends OLD10/)
    expect(welcomeItem({ state: 'failed', note: 'Locked.' })).toMatchObject({
      state: 'note',
      value: 'Locked. The popup shows the code on screen.',
      action: 'make_welcome'
    })
    for (const w of [
      { state: 'creating' },
      { state: 'unknown', note: 'x' },
      null
    ] as const)
      expect(welcomeItem(w).state).toBe('note')
  })
})

describe('the popup’s photo on the Ready screen (POP-IMG-101)', () => {
  const words = { ...clean, hasText: true, textCoverage: 0.3 }
  const a = 'https://cdn.example.com/a.jpg'
  const b = 'https://cdn.example.com/b.jpg'
  const unchecked = (): PopupContent => ({
    ...brandContent(),
    values: { ...brandContent().values, image: a },
    sources: { ...brandContent().sources, image: 'photo_library' },
    imageUnchecked: { url: a }
  })

  it('swaps GROS’s unchecked photo once a check found words on it (saved at Go live)', () => {
    const fill = autoFill(
      input({
        content: unchecked(),
        photos: [
          { url: a, kind: 'product', source: 'catalog', check: words },
          { url: b, kind: 'product', source: 'catalog', shape: 'photo' }
        ]
      })
    )
    expect(fill.changed).toContain('image')
    expect(fill.content.values.image).toBe(b)
  })

  it('gives a popup with no photo a safe one, and says when it is not checked yet', () => {
    const bare = {
      ...brandContent(),
      values: { ...brandContent().values, image: '' }
    }
    const filled = input({
      content: bare,
      photos: [{ url: a, kind: 'product', source: 'catalog', shape: 'photo' }]
    })
    const fill = autoFill(filled)
    expect(fill.content.values.image).toBe(a)
    expect(fill.content.imageUnchecked).toEqual({ url: a })
    const photo = readyChecklist(filled, fill).find((i) => i.id === 'photo')
    expect(photo).toMatchObject({ state: 'note' })
    expect(photo!.value).toMatch(/shown whole until GROS has checked it/)
  })
})

describe('the Photo line without a vision model (POP-IMG-102)', () => {
  it('says plainly that photos are checked by AI once it is connected', () => {
    const a = 'https://cdn.example.com/a.jpg'
    const bare = {
      ...brandContent(),
      values: { ...brandContent().values, image: '' }
    }
    const filled = input({
      content: bare,
      photos: [{ url: a, kind: 'product', source: 'catalog', shape: 'photo' }],
      visionReady: false
    })
    const photo = readyChecklist(filled, autoFill(filled)).find(
      (i) => i.id === 'photo'
    )
    expect(photo!.value).toBe(
      'Your product photo, shown whole. Photos are checked by AI once it’s connected.'
    )
    // Local and test runs (the fake AI): only the practice check runs.
    const practice = input({
      content: bare,
      photos: [{ url: a, kind: 'product', source: 'catalog', shape: 'photo' }],
      visionReady: false,
      visionPractice: true
    })
    expect(
      readyChecklist(practice, autoFill(practice)).find(
        (i) => i.id === 'photo'
      )!.value
    ).toBe(
      'Your product photo, shown whole. Only a practice check runs here: no AI is connected.'
    )
    // An icon or an add-on is never filled in: no photo instead.
    const iconOnly = input({
      content: bare,
      photos: [
        { url: a, kind: 'product', source: 'catalog', shape: 'icon' },
        {
          url: 'https://cdn.example.com/b.jpg',
          kind: 'product',
          source: 'catalog',
          shape: 'photo',
          addOn: true
        }
      ]
    })
    expect(autoFill(iconOnly).content.values.image).toBe('')
  })
})
