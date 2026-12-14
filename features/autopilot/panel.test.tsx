import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./actions', () => ({
  saveAutopilot: vi.fn(async () => ({})),
  pauseAutopilot: vi.fn(async () => ({}))
}))
vi.mock('@/features/offers/actions', () => ({
  saveMaxDiscount: vi.fn(async () => ({}))
}))

import { AutopilotPanel } from './panel'
import { noAutopilot } from './rules'

afterEach(cleanup)

const offers = { maxDiscountPercent: 20, revision: 3 }

describe('Run my emails (AUD-AUTO-001)', () => {
  it('shows Off and the rules to the owner, with no Pause while off', () => {
    render(
      <AutopilotPanel view={{ owner: true, autopilot: noAutopilot, offers }} />
    )
    const panel = screen.getByRole('region', { name: 'Run my emails' })
    expect(within(panel).getByText('Off')).toBeVisible()
    expect(within(panel).queryByRole('button', { name: 'Pause' })).toBeNull()
    expect(
      within(panel).getByLabelText('Let GROS run my emails')
    ).not.toBeChecked()
    expect(
      within(panel).getByLabelText('Max discount, percent off (0 to 100)')
    ).toHaveValue('20')
    expect(within(panel).getByLabelText('Emails per week')).toHaveValue('')
  })

  it('offers one-tap Pause when on, and Resume when paused', () => {
    render(
      <AutopilotPanel
        view={{
          owner: true,
          autopilot: { ...noAutopilot, enabled: true, revision: 2 },
          offers
        }}
      />
    )
    expect(screen.getByText('On')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Pause' })).toBeVisible()
    cleanup()
    render(
      <AutopilotPanel
        view={{
          owner: true,
          autopilot: { ...noAutopilot, enabled: true, paused: true },
          offers
        }}
      />
    )
    expect(screen.getByText('Paused')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Resume' })).toBeVisible()
  })

  it('shows staff the state only, and says when it could not be read', () => {
    render(
      <AutopilotPanel
        view={{
          owner: false,
          autopilot: { ...noAutopilot, enabled: true },
          offers
        }}
      />
    )
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull()
    expect(screen.queryByText('Autopilot rules')).toBeNull()
    cleanup()
    render(
      <AutopilotPanel view={{ owner: true, autopilot: null, offers: null }} />
    )
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The autopilot did not open'
    )
  })
})
