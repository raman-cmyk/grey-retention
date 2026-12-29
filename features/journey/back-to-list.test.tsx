import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { BackLink, ForgetList, rememberList } from './back-to-list'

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
  it('returns to Live flows with its list, days and search', () => {
    expect(back()).toBe('/journey')
    const list = '/journey/live?days=90&show=draft&find=50%25+off%3B+vip'
    rememberList(list)
    expect(back()).toBe(list)
    rememberList('/journey/live')
    expect(back()).toBe('/journey/live')
  })

  it('goes to Journey once another tab of Flows was opened', () => {
    rememberList('/journey/live?show=draft')
    render(<ForgetList />)
    expect(back()).toBe('/journey')
  })

  it('never leaves Flows, whatever the cookie says', () => {
    for (const bad of [
      'https://example.com',
      '//example.com/journey/live',
      '/journey/live.example.com',
      'javascript:alert(1)'
    ]) {
      rememberList(bad)
      expect(back()).toBe('/journey')
    }
    document.cookie = 'gros-flows-list=%E0%A4%A; path=/journey'
    expect(back()).toBe('/journey')
  })
})
