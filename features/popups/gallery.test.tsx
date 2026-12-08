import { describe, expect, it, vi } from 'vitest'

// The screen's server actions are not under test (and are server-only).
vi.mock('./actions', () => ({ chooseStyle: vi.fn() }))

import { rowNumbers, stateWord } from './gallery'

describe('POP-001 the popup rows', () => {
  it('say the state in one word', () => {
    expect(stateWord('Draft: not on your website')).toBe('Draft')
    expect(stateWord('Live: Klaviyo shows it on your website')).toBe('Live')
    expect(stateWord('Waiting: published in GROS, not in Klaviyo yet.')).toBe(
      'Waiting'
    )
    expect(stateWord('Paused: your website does not show it')).toBe('Off')
    expect(stateWord('Archived')).toBe('Archived')
  })

  it('show three numbers from the count words', () => {
    expect(rowNumbers('1240 views · 86 sign-ups · 6.9% converted')).toEqual({
      views: '1,240',
      signups: '86',
      rate: '6.9%'
    })
    expect(rowNumbers('3 views · 0 sign-ups · 0% converted')).toEqual({
      views: '3',
      signups: '0',
      rate: '0%'
    })
    expect(rowNumbers('No visits recorded yet')).toEqual({
      views: '0',
      signups: '0',
      rate: '—'
    })
  })
})
