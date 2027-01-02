import { describe, expect, it } from 'vitest'
import { plainSubject, shortTitle } from './plain-subject'

describe('a subject without Klaviyo code', () => {
  it.each([
    [
      "{% if first_name %}{{ first_name }}, {% endif %}here's to a beautiful year",
      "Here's to a beautiful year"
    ],
    ["{{ first_name|default:'Friend' }}, it is back", 'Friend, it is back'],
    ['Hi {{ first_name }}, it is back', 'Hi, it is back'],
    [
      '{% if first_name %}{{ first_name }}{% else %}Hello{% endif %}, new linen',
      'Hello, new linen'
    ],
    ['{{ first_name }}', 'Email without a subject'],
    ['iPhone cases are here', 'iPhone cases are here'],
    ['20% off {this weekend}', '20% off {this weekend}']
  ])('%s', (raw, words) => expect(plainSubject(raw)).toBe(words))
})

describe('shortTitle', () => {
  it('keeps the name when a whole brief stands in its place', () => {
    expect(
      shortTitle(
        'New Year kitchen: Focus on keeping the kitchen simple for the new year and show the Bread Bag.'
      )
    ).toBe('New Year kitchen')
    expect(shortTitle('How to wash linen')).toBe('How to wash linen')
    const long = shortTitle('a long name without any stop '.repeat(6))
    expect(long.length).toBeLessThanOrEqual(65)
    expect(long.endsWith('…')).toBe(true)
  })
})
