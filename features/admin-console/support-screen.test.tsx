import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./actions', () => ({ endSupport: vi.fn(), startSupport: vi.fn() }))
import { SupportCard } from './support-screen'
import { auditWords } from './words'

afterEach(cleanup)
const store = '00000000-0000-4000-8000-000000000102'
const visit = {
  id: '00000000-0000-4000-8000-0000000000e1',
  admin: 'Sam Support',
  mine: true,
  reason: 'Check the drafts',
  startsAt: '2026-12-07T09:00:00Z',
  endsAt: '2026-12-07T10:00:00Z',
  endedAt: null,
  open: true
}

describe('support visits on the store page (ADM-SUPPORT)', () => {
  it('keeps the visit form closed until opened, and lists past visits', () => {
    render(
      <SupportCard
        store={store}
        active
        visits={[{ ...visit, mine: false, open: false }]}
      />
    )
    expect(screen.getByText('Open as support')).toBeInTheDocument()
    const rows = within(screen.getByRole('table', { name: 'Support visits' }))
    expect(rows.getByText('Check the drafts')).toBeInTheDocument()
    expect(rows.getByText(/^Ran out/)).toBeInTheDocument()
  })

  it('offers to end the admin’s own open visit instead', () => {
    render(<SupportCard store={store} active visits={[visit]} />)
    expect(
      screen.getByRole('button', { name: 'End my visit' })
    ).toBeInTheDocument()
    expect(screen.queryByText('Open as support')).toBeNull()
  })

  it('does not offer a visit to a paused store', () => {
    render(<SupportCard store={store} active={false} visits={[]} />)
    expect(screen.queryByText('Open as support')).toBeNull()
    expect(
      screen.getByText('The store is paused. Reopen it to visit.')
    ).toBeInTheDocument()
  })

  it('writes the visits in the admin log in words', () => {
    expect(
      auditWords('support_started', 'North Shop', {
        hours: 1,
        reason: 'Check the drafts'
      })
    ).toBe('Opened North Shop as support for 1 hour: Check the drafts')
    expect(auditWords('support_ended_by_store', 'North Shop', {})).toBe(
      'The store North Shop ended GROS support’s visit'
    )
  })
})
