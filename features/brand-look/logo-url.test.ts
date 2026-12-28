import { describe, expect, it } from 'vitest'
import { brandLogoFile, brandLogoUrl } from './logo-url'

describe('brandLogoFile', () => {
  const origin = 'https://gros.example'
  const id = '6f9619ff-8b86-4d01-b42d-00cf4fc964ff'
  it('finds the stored file of a logo this app serves, and of no other', () => {
    expect(brandLogoFile(origin, brandLogoUrl(origin, id))).toBe(`${id}.png`)
    for (const url of [
      `https://cdn.example/api/brand/logo/${id}`,
      `${origin}/api/brand/logo/../../secret`,
      `${origin}/api/brand/logo/${id}/x`,
      `${origin}/logo.png`
    ])
      expect(brandLogoFile(origin, url), url).toBeNull()
  })
})
