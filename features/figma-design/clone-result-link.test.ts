import { it, expect } from 'vitest'
import { nativeFigmaResultLink } from './clone-result-link'
it('exposes only the canonical saved native file and frame URL', () => {
  const value = {
    fileKey: 'fixture',
    frameId: '1:2',
    url: 'https://www.figma.com/design/fixture?node-id=1-2'
  }
  expect(nativeFigmaResultLink(value)).toBe(value.url)
  expect(
    nativeFigmaResultLink({ ...value, url: 'https://foreign.test/' })
  ).toBeNull()
  expect(nativeFigmaResultLink({ ...value, frameId: '1:3' })).toBeNull()
  expect(nativeFigmaResultLink(null)).toBeNull()
})
