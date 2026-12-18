import { expect, it } from 'vitest'
import { socialProfileUrl } from './social-platforms'

it('accepts a profile only on its selected platform', () => {
  expect(
    socialProfileUrl('instagram', 'https://www.instagram.com/sample/')
  ).toBe('https://www.instagram.com/sample/')
  expect(
    socialProfileUrl('instagram', 'https://instagram.com.fake.com/sample')
  ).toBeNull()
  expect(
    socialProfileUrl('instagram', 'https://evil.com@instagram.com/sample')
  ).toBeNull()
  expect(socialProfileUrl('instagram', 'https://instagram.com/')).toBeNull()
})
