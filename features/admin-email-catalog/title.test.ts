import { expect, it } from 'vitest'
import { catalogTitle } from './title'

const title = 'Example-Brand__Claim-Your-Free-Trial__82641e39.jpg'
it.each([
  [{ title, labels: { headline: 'Free Trial Set' } }, 'Free Trial Set'],
  [{ title, labels: { headline: ' ' } }, 'Claim Your Free Trial'],
  [{ title, labels: null }, 'Claim Your Free Trial'],
  [{ title: 'Autumn routine.png', labels: null }, 'Autumn routine'],
  [{ title: 'WS-1 Welcome', labels: null }, 'WS-1 Welcome']
])('names an email for people, not files: %j', (row, expected) => {
  expect(catalogTitle(row)).toBe(expected)
})
