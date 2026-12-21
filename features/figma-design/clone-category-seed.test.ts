import { describe, it, expect } from 'vitest'
import { seedCloneCategoryMap } from './clone-category-seed'
const tenant = '11111111-1111-4111-8111-111111111111'
describe('Shopify category evidence seed', () => {
  it('imports observed types without approving them', () => {
    const r = seedCloneCategoryMap(tenant, {
      site: 'https://brand.example',
      catalog: [
        { id: 'p', url: 'https://www.brand.example/products/sun', active: true }
      ],
      products: [
        { id: 1, handle: 'sun', product_type: 'Sun care', tags: ['Summer'] }
      ]
    })
    expect(r.map.categories[0]).toMatchObject({
      name: 'Sun care',
      productIds: ['p']
    })
    expect(r.map.approval).toBeNull()
    expect(r.unassigned).toEqual([])
  })
  it('does not treat a title or subscription tag as a category', () => {
    const r = seedCloneCategoryMap(tenant, {
      site: 'https://brand.example',
      catalog: [
        {
          id: 'p',
          url: 'https://brand.example/products/sunscreen',
          active: true
        }
      ],
      products: [
        {
          id: 1,
          handle: 'sunscreen',
          product_type: '',
          tags: ['Loop Recurring']
        }
      ]
    })
    expect(r.map.categories).toEqual([])
    expect(r.unassigned).toHaveLength(1)
    expect(r.observed[0].tags).toEqual(['Loop Recurring'])
  })
  it('refuses cross-store catalog records', () =>
    expect(() =>
      seedCloneCategoryMap(tenant, {
        site: 'https://brand.example',
        catalog: [
          { id: 'p', url: 'https://other.example/products/a', active: true }
        ],
        products: []
      })
    ).toThrow('store_mismatch'))
  it('flags ambiguous and unmatched source handles', () => {
    const r = seedCloneCategoryMap(tenant, {
      site: 'https://brand.example',
      catalog: [
        { id: 'p', url: 'https://brand.example/products/a', active: true }
      ],
      products: [
        { id: 1, handle: 'a', product_type: 'A' },
        { id: 2, handle: 'a', product_type: 'B' }
      ]
    })
    expect(r.unassigned).toHaveLength(1)
    expect(r.map.categories).toEqual([])
  })
})
