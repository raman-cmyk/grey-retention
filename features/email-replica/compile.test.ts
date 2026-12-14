// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  compileReplica,
  cutoutPlaceholder,
  replicaAssets,
  replicaIssues
} from './compile'
import { unknownFacts } from '@/features/email/assembly/inputs'
import type { ReplicaSource } from './source'
import type { ReplicaOutput } from './contracts'

const store = {
  brand: {
    name: 'North Sample',
    site: 'https://north.example',
    font: 'Arial',
    ink: '#111111',
    background: '#ffffff',
    accent: '#24533d',
    dark: '#112211'
  },
  products: [
    {
      id: 'p1',
      title: 'Everyday Shirt',
      price: '$29.00',
      image: 'https://north.example/shirt.jpg',
      url: 'https://north.example/shirt',
      featurable: true
    }
  ],
  facts: unknownFacts
}
const source: ReplicaSource = {
  html: '<p>A unique reference sentence about a distant mountain.</p>',
  sections: [
    { ordinal: 1, html: '<h1>Reference</h1>' },
    { ordinal: 2, html: '<p>Details</p>' }
  ],
  images: [],
  visualMap: [],
  names: ['Other Brand'],
  subject: 'Reference',
  digest: 'a'
}
const output = (): ReplicaOutput => ({
  subject: 'Meet your next staple',
  preview: 'An easy addition to your wardrobe',
  sections: [
    {
      ordinal: 1,
      purpose: 'Hero',
      html: '<h1 style="font-size:32px;color:#111111">Your everyday staple</h1><a href="https://north.example/shirt"><img src="https://north.example/shirt.jpg" alt="Everyday Shirt in a front view" width="600" style="max-width:100%;height:auto"></a>'
    },
    {
      ordinal: 2,
      purpose: 'CTA',
      html: '<p>Find your fit in the Everyday Shirt.</p><a href="https://north.example/shirt">Shop the Everyday Shirt</a>'
    }
  ],
  limitations: []
})
const check = (o = output(), s = source) =>
  replicaIssues(
    o,
    s,
    store,
    { maxDiscountPercent: 0, codes: [] },
    '2026-12-09T00:00:00Z'
  )

describe('reference replica compilation and checks', () => {
  it('compiles a brand-specific responsive email with the required footer', () => {
    expect(check()).toEqual([])
    const html = compileReplica(output(), store)
    expect(html).toContain('data-replica-section="1"')
    expect(html).toContain('organization.full_address')
    expect(html).toContain('{% unsubscribe')
    expect(html).toContain('max-width:600px')
    expect(html).toContain('replica-column')
  })
  it.each(['reverse', 'drop', 'duplicate'])(
    'rejects %s sections instead of claiming the reference was followed',
    (kind) => {
      const o = output()
      if (kind === 'reverse') o.sections.reverse()
      if (kind === 'drop') o.sections.pop()
      if (kind === 'duplicate') o.sections[1]!.ordinal = 1
      expect(check(o)).toContain(
        'Preserve every reference section exactly once in its original top-to-bottom order.'
      )
    }
  )
  it.each([
    '<script>alert(1)</script>',
    '<img src="https://north.example/shirt.jpg" alt="shirt" onerror="alert(1)">',
    '<svg><a href="javascript:alert(1)">x</a></svg>',
    '<a href="javascript&#58;alert(1)">Shop</a>',
    '<div style="background-image:u\\72l(https://other.example/a)">X</div>',
    '<p style="color:red">X</p>',
    '<p style="color:#ff0066">X</p>',
    '<p style="font-family:Competitor Font">X</p>',
    '<div>{{ secret }}</div>',
    '<style>body{color:red}</style>',
    '<a href="https://north.example/invented-sale">Sale</a>',
    '<img src="https://competitor.example/banner.jpg" alt="banner">'
  ])(
    'refuses unsafe markup, invented resources and competitor identity: %s',
    (html) => {
      const o = output()
      o.sections[1]!.html += html
      expect(check(o).length).toBeGreaterThan(0)
    }
  )
  it('catches copied wording and competitor names after entity decoding', () => {
    const o = output()
    o.sections[1]!.html +=
      '<p>Other Br&#97;nd: A unique reference sentence about a distant mountain.</p>'
    expect(check(o)).toContain(
      'Remove the reference brand name from the copy and image descriptions.'
    )
    expect(check(o)).toContain(
      'Rewrite copied reference phrases in the brand voice.'
    )
  })
  it('keeps approved product facts while rejecting invented shipping and discounts', () => {
    const o = output()
    o.sections[1]!.html +=
      '<p>Save 40% off with code MADEUP. Free shipping on every order.</p>'
    const issues = check(o).join(' ')
    expect(issues).toMatch(/discount|offer/i)
    expect(issues).toMatch(/shipping/i)
  })
  it('does not invent a product price while allowing its real formatted price', () => {
    const good = output()
    good.sections[1]!.html += '<p>Everyday Shirt $29</p>'
    expect(check(good)).toEqual([])
    good.sections[1]!.html += '<p>Just $39</p>'
    expect(check(good)).toContain(
      'Use only prices and money amounts verified in the supplied catalog and brand facts.'
    )
  })
  it('requires contiguous sections for screenshot reconstruction', () => {
    const o = output()
    o.sections[1]!.ordinal = 3
    expect(check(o, { ...source, html: null, sections: [] })).toContain(
      'Preserve every reference section exactly once in its original top-to-bottom order.'
    )
  })
  it('identifies the exact section whose product link needs repair', () => {
    const o = output()
    o.sections[1]!.html =
      '<a href="https://north.example">Shop the Everyday Shirt</a>'
    expect(check(o)).toContain(
      'Section 2: Link the Everyday Shirt button to its matching catalog product page, not the homepage or another product.'
    )
  })
  it('permits only exact confirmed lifestyle, founder and customer photos', () => {
    const confirmed = {
      lifestylePhoto: {
        image: 'https://north.example/lifestyle.jpg',
        alt: 'A shirt worn outside'
      },
      customerPhotos: [
        { image: 'https://north.example/customer.jpg', alt: 'A customer photo' }
      ],
      founder: {
        name: 'Sample Founder',
        photo: { image: 'https://north.example/founder.jpg', alt: 'Founder' }
      }
    }
    const own = { ...store, confirmed }
    for (const photo of [
      confirmed.lifestylePhoto,
      ...confirmed.customerPhotos,
      confirmed.founder.photo
    ]) {
      const o = output()
      o.sections[0]!.html += `<img src="${photo.image}" alt="${photo.alt}">`
      expect(replicaAssets(own)).toContain(photo.image)
      expect(
        replicaIssues(
          o,
          source,
          own,
          { maxDiscountPercent: 0, codes: [] },
          '2026-12-09T00:00:00Z'
        )
      ).toEqual([])
    }
    const unsafe = {
      ...store,
      confirmed: {
        customerPhotos: [{ image: 'javascript:alert(1)', alt: 'Rejected' }]
      }
    }
    expect(replicaAssets(unsafe)).not.toContain('javascript:alert(1)')
    expect(replicaAssets(own)).not.toContain(
      'https://north.example/unconfirmed.jpg'
    )
    const unconfirmed = output()
    unconfirmed.sections[0]!.html +=
      '<img src="https://north.example/unconfirmed.jpg" alt="Unconfirmed photo">'
    expect(
      replicaIssues(
        unconfirmed,
        source,
        own,
        { maxDiscountPercent: 0, codes: [] },
        '2026-12-09T00:00:00Z'
      )
    ).toContain(
      'Every image must use an exact supplied brand or catalog image URL.'
    )
  })

  it('PHOTO-TAG-001: allows tagged brand photos, refuses cropping one with words, and swaps cut-out placeholders for real links', () => {
    const placeholder = cutoutPlaceholder('p1')
    const tagged = {
      ...store,
      photos: [
        {
          id: 'P1',
          url: 'https://north.example/label.jpg',
          kind: 'infographic' as const,
          text: 'large' as const,
          people: false,
          background: 'plain' as const,
          crop: 'whole' as const,
          aspect: 1,
          product: { id: 'p1', title: 'Everyday Shirt' },
          about: 'A shirt with callouts'
        },
        {
          id: 'C1',
          url: placeholder,
          kind: 'cutout' as const,
          text: 'none' as const,
          people: false,
          background: 'transparent' as const,
          crop: 'any' as const,
          aspect: 0.8,
          product: { id: 'p1', title: 'Everyday Shirt' },
          about: null
        }
      ],
      cutoutLinks: {
        [placeholder]: 'https://store.example/sign/cut.png?token=a&b'
      }
    }
    expect(replicaAssets(tagged).has('https://north.example/label.jpg')).toBe(
      true
    )
    const cropped = output()
    cropped.sections[0]!.html = `<a href="https://north.example/shirt"><img src="https://north.example/label.jpg" alt="Everyday Shirt with callouts" style="width:300px;height:300px;border-radius:50%"></a>`
    const issues = replicaIssues(
      cropped,
      source,
      tagged,
      { maxDiscountPercent: 0, codes: [] },
      '2026-12-09T00:00:00Z'
    )
    expect(
      issues.some((i) =>
        i.startsWith('Section 1: Photo P1 has words or badges on it')
      )
    ).toBe(true)
    const circled = output()
    circled.sections[0]!.html = `<a href="https://north.example/shirt"><img src="${placeholder}" alt="Everyday Shirt cut out" style="width:300px;height:300px;border-radius:50%"></a>`
    const html = compileReplica(circled, tagged)
    expect(html).toContain(
      'src="https://store.example/sign/cut.png?token=a&amp;b"'
    )
    expect(html).not.toContain(placeholder)
  })
})
