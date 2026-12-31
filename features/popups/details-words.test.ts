import { describe, expect, it } from 'vitest'
import { defaultDisplay, type DisplayRules } from './content'
import { whenWords } from './details-words'

const when = (display: Partial<DisplayRules>) =>
  whenWords({ display: { ...defaultDisplay, ...display } })

describe('when a popup opens, in words', () => {
  it('says what automatic really does, not the saved seconds', () => {
    expect(when({ delaySeconds: 5 })).toBe('After 10 seconds, 8 on phones')
    expect(when({ delaySeconds: 5, devices: 'mobile' })).toBe('After 8 seconds')
    expect(when({ delaySeconds: 5, devices: 'desktop' })).toBe(
      'After 10 seconds'
    )
    expect(when({ delaySeconds: 30 })).toBe('After 30 seconds')
  })
  it('says the owner’s own seconds in manual', () => {
    expect(when({ mode: 'manual', delaySeconds: 0 })).toBe('Right away')
    expect(when({ mode: 'manual', delaySeconds: 1 })).toBe('After 1 second')
  })
  it('never says the popup waits for the small button: it does not', () => {
    expect(
      when({ mode: 'manual', delaySeconds: 6, teaserTiming: 'before' })
    ).toBe('After 6 seconds')
  })
})
