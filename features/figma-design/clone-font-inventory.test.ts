import { it, expect } from 'vitest'
import { availableCloneFont } from './clone-font-inventory'
it('requires an available weight and italic variant before planning native text', () => {
  const fonts = [
    { family: 'Brand', style: 'Regular' },
    { family: 'Brand', style: 'Semi Bold Italic' }
  ]
  expect(
    availableCloneFont({ family: 'Brand', weight: 600, italic: true }, fonts)
      ?.style
  ).toBe('Semi Bold Italic')
  expect(
    availableCloneFont({ family: 'Brand', weight: 700, italic: false }, fonts)
  ).toBeNull()
  expect(
    availableCloneFont({ family: 'Other', weight: 400, italic: false }, fonts)
  ).toBeNull()
})
