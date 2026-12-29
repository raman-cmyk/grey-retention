import { describe, expect, it } from 'vitest'
import {
  brandPart,
  brandParts,
  brandTab,
  brandTabHref,
  editSectionHref,
  partOfHref
} from './tabs'

describe('the Brand parts', () => {
  it('lists the menu in order, in groups', () => {
    expect(brandParts.map((p) => p.key)).toEqual([
      'overview',
      'about',
      'voice',
      'rules',
      'look',
      'footer',
      'products',
      'photos',
      'offers',
      'angles'
    ])
    expect(new Set(brandParts.map((p) => p.group)).size).toBe(3)
  })

  it('reads the part an address names', () => {
    expect(brandPart('voice')).toBe('voice')
    expect(brandPart('footer')).toBe('footer')
    // Changes is gone from Brand (his list, 28 Dec).
    expect(brandPart('changes')).toBeNull()
    expect(brandPart('overview')).toBeNull()
    expect(brandPart('nope')).toBeNull()
    expect(brandPart(undefined)).toBeNull()
  })

  it('reads the part an old ?tab= address meant', () => {
    expect(brandTab('profile')).toBe('voice')
    expect(brandTab('look')).toBe('look')
    expect(brandTab(['products', 'look'])).toBe('products')
    expect(brandTab(undefined)).toBe('overview')
    expect(brandTab('nope')).toBe('overview')
    expect(brandTab('history')).toBe('overview')
    expect(brandTab('images')).toBe('photos')
    expect(brandTab('offers')).toBe('offers')
  })

  it('gives each part its own address, at a card when asked', () => {
    expect(brandTabHref('overview')).toBe('/brand')
    expect(brandTabHref('overview', 'version')).toBe('/brand#version')
    expect(brandTabHref('look')).toBe('/brand/look')
    expect(brandTabHref('look', 'colors')).toBe('/brand/look#colors')
    expect(editSectionHref('identity')).toBe(
      '/brand/about?edit=identity#identity'
    )
    expect(editSectionHref('tone')).toBe('/brand/voice?edit=tone#tone')
  })

  it('knows which part a link opens', () => {
    expect(partOfHref('/brand/look#colors')).toBe('look')
    expect(partOfHref('/brand/offers?edit=1')).toBe('offers')
    expect(partOfHref('/brand/about?edit=identity#identity')).toBe('about')
    expect(partOfHref('/brand#needs')).toBe('overview')
    expect(partOfHref('/settings/connections')).toBeNull()
  })
})
