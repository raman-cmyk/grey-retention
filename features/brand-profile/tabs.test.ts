import { describe, expect, it } from 'vitest'
import { brandTab, brandTabHref } from './tabs'

describe('the Brand page parts', () => {
  it('reads the part from ?tab=, Overview for anything else', () => {
    expect(brandTab('look')).toBe('look')
    expect(brandTab(['products', 'look'])).toBe('products')
    expect(brandTab(undefined)).toBe('overview')
    expect(brandTab('nope')).toBe('overview')
    // The History part moved under Voice (UI-BRAND-4).
    expect(brandTab('history')).toBe('overview')
    expect(brandTab('images')).toBe('images')
    expect(brandTab('offers')).toBe('offers')
  })

  it('gives each part its address, at a card when asked', () => {
    expect(brandTabHref('overview')).toBe('/brand')
    expect(brandTabHref('overview', 'version')).toBe('/brand#version')
    expect(brandTabHref('look', 'design')).toBe('/brand?tab=look#design')
  })
})
