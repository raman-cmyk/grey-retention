import { describe, expect, it } from 'vitest'
import { pilotHeard, plainYes } from './pilot'

describe('a yes that may send an email', () => {
  it.each([
    'yes',
    'Yes, send it',
    'ok go',
    'looks good, send it!',
    'perfect',
    'you decide the rest',
    'love it'
  ])('takes "%s" as a yes', (said) => expect(plainYes(said)).toBe(true))
  it.each([
    'is this one final?',
    'yes but make it shorter',
    "don't send it",
    'don’t send it',
    'send it on Friday',
    'send it at 10',
    'not good',
    'yes if the code works',
    'wait',
    'who gets it',
    'send me a test',
    ''
  ])('asks once more after "%s"', (said) => expect(plainYes(said)).toBe(false))
  it('ignores something the model made up', () => {
    expect(pilotHeard.parse({ do: 'send_now', id: 'x' })).toBeNull()
    expect(pilotHeard.parse({ do: 'off' })).toEqual({
      do: 'off',
      id: null,
      wish: null,
      date: null
    })
  })
})
