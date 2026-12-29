import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { BackLink, rememberList } from './back-to-list'

const back = () => {
  cleanup()
  render(<BackLink href="/journey">Back</BackLink>)
  return screen.getByRole('link', { name: 'Back' }).getAttribute('href')
}
// The cookie belongs to the Flows pages.
window.history.replaceState(null, '', '/journey/FlwWin')
afterEach(() => {
  cleanup()
  rememberList(null)
})

describe('Back on a flow (FLOW-BACK-001)', () => {
  it('returns to Flows as it was left: its group, days and search', () => {
    expect(back()).toBe('/journey')
    const list = '/journey?days=90&show=draft&find=50%25+off%3B+vip'
    rememberList(list)
    expect(back()).toBe(list)
  })

  it('never leaves Flows, whatever the cookie says', () => {
    for (const bad of [
      'https://example.com',
      '//example.com/journey',
      '/journey.example.com',
      '/journey/live?show=draft',
      'javascript:alert(1)'
    ]) {
      rememberList(bad)
      expect(back()).toBe('/journey')
    }
    document.cookie = 'gros-flows-list=%E0%A4%A; path=/journey'
    expect(back()).toBe('/journey')
  })
})
