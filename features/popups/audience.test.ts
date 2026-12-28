import { describe, expect, it } from 'vitest'
import { canChooseLeaving, shownToNobody, switchAudience } from './audience'
import { parseContent } from './content'

describe('who sees the popup (POP-VISIT-302)', () => {
  it('switches one visitor and goes back to the plain default', () => {
    const off = switchAudience(undefined, 'bought')
    expect(off).toEqual(['bought'])
    expect(switchAudience(off, 'new')).toEqual(['new', 'bought'])
    expect(switchAudience(off, 'bought')).toBeUndefined()
  })
  it('knows when nobody is left: leaving is a moment, not a visitor', () => {
    expect(shownToNobody({ hideFrom: ['new', 'returning', 'leaving'] })).toBe(
      false
    )
    expect(shownToNobody({ hideFrom: ['new', 'returning', 'bought'] })).toBe(
      true
    )
  })
  it('asks about leaving only where that moment counts', () => {
    expect(canChooseLeaving({ devices: 'all', mode: 'ai' })).toBe(true)
    expect(canChooseLeaving({ devices: 'mobile', mode: 'ai' })).toBe(false)
    expect(canChooseLeaving({ devices: 'all', mode: 'manual' })).toBe(false)
  })
  it('is kept with the popup, and refuses an unknown visitor', () => {
    const display = (hideFrom: string[]) =>
      parseContent({ display: { hideFrom } })
    expect(display(['returning']).content.display.hideFrom).toEqual([
      'returning'
    ])
    expect(
      display(['everyone']).problems.some((p) => p.field === 'display')
    ).toBe(true)
  })
})
