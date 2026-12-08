import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/features/admin-console/actions', () => ({ endSupport: vi.fn() }))
vi.mock('./actions', () => ({ endStoreSupport: vi.fn() }))
import { SupportBanner, until } from './banner'

afterEach(cleanup)
const store = '00000000-0000-4000-8000-000000000102'
const props = {
  store,
  storeName: 'North Shop',
  timezone: 'Asia/Kathmandu',
  canEnd: true
}

describe('the support banner (ADM-SUPPORT)', () => {
  it('writes the end time in the store’s own time zone', () => {
    const now = new Date('2026-12-07T09:00:00Z')
    expect(until('2026-12-07T10:00:00Z', 'Asia/Kathmandu', now)).toBe('15:45')
    expect(until('2026-12-07T10:00:00Z', 'Not/AZone', now)).toBe('10:00')
    // A day-long visit ends tomorrow, and says so.
    expect(until('2026-12-08T09:00:00Z', 'UTC', now)).toBe('8 Dec, 09:00')
  })

  it('shows nothing when no visit is open', () => {
    const { container } = render(
      <SupportBanner status={{ mine: null, open: [] }} {...props} />
    )
    expect(container).toBeEmptyDOMElement()
    render(<SupportBanner status={null} {...props} />)
    expect(
      screen.queryByRole('region', { name: 'GROS support visit' })
    ).toBeNull()
  })

  it('tells the visiting admin where they are and lets them leave', () => {
    render(
      <SupportBanner
        status={{
          mine: { endsAt: '2026-12-07T10:00:00Z', reason: 'Look' },
          open: []
        }}
        {...props}
      />
    )
    expect(
      screen.getByRole('region', { name: 'GROS support visit' })
    ).toHaveTextContent(
      /You are inside North Shop as GROS support until (\d+ \w+, )?15:45\. You can look, not change\./
    )
    expect(
      screen.getByRole('button', { name: 'End my visit' })
    ).toBeInTheDocument()
  })

  it('tells the owner who is visiting and why, and lets them end it', () => {
    render(
      <SupportBanner
        status={{
          mine: null,
          open: [
            {
              name: 'Sam Support',
              reason: 'Check the drafts',
              endsAt: '2026-12-07T10:00:00Z'
            }
          ]
        }}
        {...props}
      />
    )
    expect(
      screen.getByRole('region', { name: 'GROS support visit' })
    ).toHaveTextContent(
      /GROS support \(Sam Support\) can look at this store until (\d+ \w+, )?15:45: Check the drafts/
    )
    expect(
      screen.getByRole('button', { name: 'End support now' })
    ).toBeInTheDocument()
  })

  it('offers no end button to someone who cannot end it', () => {
    render(
      <SupportBanner
        status={{
          mine: null,
          open: [{ name: null, reason: 'Look', endsAt: '2026-12-07T10:00:00Z' }]
        }}
        {...props}
        canEnd={false}
      />
    )
    expect(screen.queryByRole('button')).toBeNull()
    // No name saved: no empty brackets.
    expect(
      screen.getByRole('region', { name: 'GROS support visit' })
    ).toHaveTextContent(/^GROS support can look/)
  })
})
