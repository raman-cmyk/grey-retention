import { describe, expect, it } from 'vitest'
import { defaultDisplay, parseContent } from './content'
import {
  alwaysOff,
  cleanLink,
  cleanPages,
  cleanWebsites,
  linkProblem,
  listIdFrom,
  ownHidden,
  pagesProblem,
  websitesProblem,
  withAlwaysOff
} from './page-address'
import { settledNumber, typedNumber } from './number-rule'

describe('page addresses the owner types', () => {
  it.each([
    ['products/soap', '/products/soap'],
    ['https://shop.example.com/collections/new?sort=1#top', '/collections/new'],
    ['www.shop.example.com/pages/a/', '/pages/a'],
    ['/products/*', '/products/*'],
    ['*', '/*'],
    ['/pages/été', '/pages/%C3%A9t%C3%A9'],
    ['/a\n\n a \n/b', '/a\n/b']
  ])('puts %j right', (typed, saved) => {
    expect(cleanPages(typed)).toBe(saved)
    // What the field accepts, saving accepts.
    expect(pagesProblem(saved, 'hide')).toBeNull()
    expect(
      parseContent({ display: { include: saved.split('\n') } }).problems
    ).toEqual([])
  })
  it('says what cannot be kept, at the field', () => {
    expect(pagesProblem('/a+b', 'show')).toBe('Use * instead of + in /a+b')
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => `/p${i}`).join('\n')
    expect(pagesProblem(many(20), 'show')).toBeNull()
    expect(pagesProblem(many(21), 'show')).toMatch(/20 pages/)
    // The ones that are always off count as well.
    expect(pagesProblem(many(18), 'hide')).toMatch(/17 pages/)
    expect(pagesProblem(`/${'a'.repeat(201)}`, 'show')).toMatch(/too long/)
  })
  it.each(['/cart', '/checkout*', '/account/login', '/en/checkouts/x'])(
    'says that it never shows on %s',
    (path) => {
      expect(pagesProblem(path, 'show')).toContain(path)
      expect(pagesProblem(path, 'hide')).toBeNull()
    }
  )
  it('keeps cart, checkout and account off whatever he types', () => {
    expect([...alwaysOff]).toEqual(defaultDisplay.exclude)
    expect(ownHidden(alwaysOff.join('\n'))).toBe('')
    for (const own of ['', '/pages/a', '/pages/a\n\n', '/cart*\n/x\n'])
      expect(ownHidden(withAlwaysOff(own))).toBe(own)
    // An older popup had them in another order, or had lost them.
    expect(ownHidden('/x\n/cart*')).toBe('/x')
    expect(withAlwaysOff(ownHidden('/x'))).toContain('/checkout*')
  })
})

describe('websites, links and list IDs', () => {
  it('adds a missing https and drops the page', () => {
    expect(cleanWebsites('Shop.Example.com/pages\nhttp://a.example')).toBe(
      'https://shop.example.com\nhttps://a.example'
    )
    expect(cleanWebsites('http://localhost:3000/x')).toBe(
      'http://localhost:3000'
    )
    expect(websitesProblem('shop.example.com')).toBeNull()
    expect(websitesProblem('')).toBeNull()
    expect(websitesProblem('my shop')).toBe('my shop is not a website address.')
  })
  it('puts a privacy link right', () => {
    expect(cleanLink('shop.example.com/privacy')).toBe(
      'https://shop.example.com/privacy'
    )
    expect(cleanLink('policies/privacy-policy')).toBe(
      '/policies/privacy-policy'
    )
    expect(cleanLink('http://a.example/p')).toBe('https://a.example/p')
    expect(linkProblem('')).toBeNull()
    expect(linkProblem('/policies/privacy')).toBeNull()
    expect(linkProblem('our privacy page')).toMatch(/Use a link/)
  })
  it('reads a list ID, also from a Klaviyo link', () => {
    expect(listIdFrom(' LstFar ')).toBe('LstFar')
    expect(listIdFrom('https://www.klaviyo.com/list/AbC123/news')).toBe(
      'AbC123'
    )
    expect(listIdFrom('my list')).toBeNull()
    expect(listIdFrom('')).toBeNull()
  })
})

describe('numbers with limits', () => {
  const limits = { min: 1, max: 365 }
  it('takes only a whole number inside them', () => {
    expect(typedNumber('14', limits).value).toBe(14)
    for (const text of ['', '0', '366', '2.5', '-1', 'x'])
      expect(typedNumber(text, limits)).toEqual({
        value: null,
        problem: 'A whole number from 1 to 365.'
      })
  })
  it('leaves a good one behind', () => {
    expect(settledNumber('', 7, limits)).toBe(7)
    expect(settledNumber('999', 7, limits)).toBe(365)
    expect(settledNumber('0', 7, limits)).toBe(1)
    expect(settledNumber('2.6', 7, limits)).toBe(3)
  })
})
