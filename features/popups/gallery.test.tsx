import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

// The screen's server actions are not under test (and are server-only).
vi.mock('./actions', () => ({ chooseStyle: vi.fn() }))

import { PopupsScreen, rowNumbers, stateWord } from './gallery'

afterEach(cleanup)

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

  it.each([
    'No visits recorded yet',
    '0 views · 0 sign-ups · — converted',
    '0 views · 0 sign-ups · 0% converted'
  ])('omits empty performance rows for %s', (counts) => {
    render(
      <PopupsScreen
        popups={[
          {
            id: 'saved-popup',
            name: 'Welcome popup',
            state: 'Draft: not on your website',
            style: 'Welcome v1',
            counts
          }
        ]}
        gallery={[]}
        canEdit
      />
    )
    const card = screen.getByRole('link', { name: /Welcome popup/ })
    // A popup opens on its Ready to go live page (POP-AUTO-101).
    expect(card).toHaveAttribute('href', '/popups/saved-popup/ready')
    expect(card).not.toHaveTextContent(/views|sign-ups|rate/)
  })

  it.each([
    [
      '1240 views · 86 sign-ups · 6.9% converted',
      '1,240 views',
      '86 sign-ups',
      '6.9% sign-up rate'
    ],
    [
      '3 views · 0 sign-ups · 0% converted',
      '3 views',
      '0 sign-ups',
      '0% sign-up rate'
    ],
    [
      '0 views · 3 sign-ups · — converted',
      '0 views',
      '3 sign-ups',
      '— sign-up rate'
    ]
  ])('retains recorded performance for %s', (counts, views, signups, rate) => {
    render(
      <PopupsScreen
        popups={[
          {
            id: 'saved-popup',
            name: 'Welcome popup',
            state: 'Off: your website does not show it',
            style: 'Welcome v1',
            counts
          }
        ]}
        gallery={[]}
        canEdit
      />
    )
    const card = screen.getByRole('link', { name: /Welcome popup/ })
    expect(card).toHaveTextContent(views)
    expect(card).toHaveTextContent(signups)
    expect(card).toHaveTextContent(rate)
  })

  it('shows what GROS is testing and the lift since launch (POP-AUTO-103)', () => {
    render(
      <PopupsScreen
        popups={[
          {
            id: 'live-popup',
            name: 'Live popup',
            state: 'Live: your store shows it',
            style: 'Welcome v1',
            counts: '1240 views · 86 sign-ups · 6.9% converted',
            testing: 'Testing now: Headline, 40% done',
            lift: '+12% since launch'
          }
        ]}
        gallery={[]}
        canEdit
      />
    )
    const card = screen.getByRole('link', { name: /Live popup/ })
    expect(card).toHaveTextContent('Live')
    expect(card).toHaveTextContent('6.9% sign-up rate')
    expect(card).toHaveTextContent('+12% since launch')
    expect(card).toHaveTextContent('Testing now: Headline, 40% done')
  })

  it('shows what needs the owner instead of the test (POP-AUTO-104)', () => {
    render(
      <PopupsScreen
        popups={[
          {
            id: 'live-popup',
            name: 'Live popup',
            state: 'Off: your website does not show it',
            style: 'Welcome v1',
            counts: 'No visits recorded yet',
            testing: 'Testing now: Headline, 40% done',
            alert:
              'GROS paused “Live popup”: its code WELCOME20 is no longer active.'
          }
        ]}
        gallery={[]}
        canEdit
      />
    )
    const card = screen.getByRole('link', { name: /Live popup/ })
    expect(card).toHaveTextContent('WELCOME20 is no longer active')
    expect(card).not.toHaveTextContent('Testing now')
  })
})
