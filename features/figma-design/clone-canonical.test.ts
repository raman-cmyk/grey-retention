import { describe, it, expect } from 'vitest'
import { measuredLineCount } from './clone-canonical'
describe('measured text lines', () => {
  it('keeps mixed cap heights on one line and separates the following line', () => {
    expect(
      measuredLineCount([
        { x: 0, y: 10, width: 30, height: 20 },
        { x: 35, y: 16, width: 40, height: 14 },
        { x: 0, y: 40, width: 30, height: 20 }
      ])
    ).toBe(2)
  })
  it('normalizes the measured ribbon angle before counting lines', () => {
    expect(
      measuredLineCount(
        [
          { x: 0, y: 30, width: 30, height: 18 },
          { x: 300, y: 9, width: 40, height: 18 }
        ],
        -4
      )
    ).toBe(1)
  })
})
