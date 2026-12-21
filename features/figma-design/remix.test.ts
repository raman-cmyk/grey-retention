// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { remixDesign, designProblems } from './remix'
import { workspaceSchema } from './workspace'
import {
  blueprint,
  section,
  image,
  text,
  gridSection
} from '@/features/email/design-engine/fixtures'
import { forStorage } from '@/features/email/design-engine/stored'
import { partsOf } from '@/features/email/design-engine/blueprint'
const workspace = workspaceSchema.parse({
  tenantId: '11111111-1111-4111-8111-111111111111',
  name: 'Example',
  site: 'https://brand.example',
  bookVersion: 1,
  book: '{}',
  colors: { ink: '#222222', paper: '#fff9ee', accent: '#b88a3b' },
  fonts: ['Inter'],
  logos: [],
  guidelines: []
})
const photo = {
  src: 'https://brand.example/item.jpg',
  width: 600,
  height: 600,
  alt: 'Brand product'
}
const input = {
  source: forStorage(
    blueprint({ sections: [section({ items: [image()] }), gridSection(2)] })
  ),
  brand: {
    name: workspace.name,
    site: workspace.site,
    ink: '#222222',
    background: '#fff9ee',
    accent: '#b88a3b',
    dark: '#222222',
    headingFont: 'Inter',
    bodyFont: 'Inter',
    logo: null,
    photos: [photo]
  },
  products: [
    {
      id: 'a',
      title: 'Everyday balm',
      price: '$25.00',
      url: workspace.site,
      photo
    },
    {
      id: 'b',
      title: 'Daily soap',
      price: '$10.00',
      url: workspace.site,
      photo
    }
  ],
  words: {
    headline: [
      'Your daily ritual',
      'Everyday essentials',
      'A little time for you'
    ],
    body: [
      'Take a moment and explore our everyday collection.',
      'Build a routine that feels like your own.'
    ],
    button: ['Explore the collection']
  },
  rules: { offer: null, maxDiscountPercent: 0 }
}
const jobId = '22222222-2222-4222-8222-222222222222',
  refId = '33333333-3333-4333-8333-333333333333'
describe('visual-reference remix and quality gate', () => {
  it('rebuilds native hierarchy from visual structure with brand assets and locked copy', () => {
    const result = remixDesign(workspace, jobId, refId, input)
    expect(designProblems(result.blueprint)).toEqual([])
    expect(result.blueprint.sections.map((s) => s.kind)).toEqual([
      'header',
      'hero',
      'product_grid',
      'text',
      'button',
      'footer'
    ])
    const parts = result.blueprint.sections.flatMap((s) => partsOf(s.items))
    expect(
      parts.filter((p) => p.type === 'image').every((p) => p.src === photo.src)
    ).toBe(true)
    expect(result.blueprint.body).toBe(workspace.colors.paper)
    expect(JSON.stringify(result.structure)).not.toContain(
      'https://brand.example'
    )
  })
  it('refuses a text-only reference, missing brand artwork and unsupported offers', () => {
    expect(() =>
      remixDesign(workspace, jobId, refId, {
        ...input,
        source: forStorage(
          blueprint({ sections: [section({ items: [text()] })] })
        )
      })
    ).toThrow('visual_reference_required')
    expect(() =>
      remixDesign(workspace, jobId, refId, {
        ...input,
        brand: { ...input.brand, photos: [] },
        products: []
      })
    ).toThrow('brand_photo_required')
    expect(() =>
      remixDesign(workspace, jobId, refId, {
        ...input,
        words: { ...input.words, headline: ['Save 50% today'] }
      })
    ).toThrow('campaign_copy_not_allowed')
  })
  it('rejects the repeated-fragment output found in the live transport test', () => {
    const repeated = 'Start with the products you reach for each day.'
    const bad = blueprint({
      sections: [
        section({
          items: [
            text({ runs: [{ text: repeated }] }),
            text({ runs: [{ text: repeated }] })
          ]
        })
      ]
    })
    expect(designProblems(bad)).toEqual(
      expect.arrayContaining([
        'headline_missing',
        'brand_mark_missing',
        'cta_missing',
        'repeated_copy'
      ])
    )
  })
})
