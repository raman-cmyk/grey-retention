import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { StoreRow } from './data'
import { StoreDirectory } from './store-directory'

vi.mock('./actions', () => ({ updateStore: vi.fn() }))

const cedar: StoreRow = {
  id: '00000000-0000-4000-8000-000000000101',
  name: 'Cedar Lane',
  slug: 'cedar-lane',
  status: 'active',
  timezone: 'UTC',
  onboarding: 'complete',
  createdAt: '2026-12-01T00:00:00Z',
  owner: 'owner@cedar.test',
  ownerInvite: null,
  members: 2,
  invites: 0,
  klaviyo: 'active',
  lastActivity: '2026-12-02T00:00:00Z'
}
const birch: StoreRow = {
  ...cedar,
  id: '00000000-0000-4000-8000-000000000102',
  name: 'Birch House',
  slug: 'birch-shop',
  status: 'paused',
  onboarding: 'in_progress',
  owner: null,
  ownerInvite: 'invite@birch.test',
  klaviyo: 'revoked',
  lastActivity: null
}

afterEach(cleanup)

describe('the Stores directory', () => {
  it('combines search by invited owner or slug with store and connection filters', () => {
    render(<StoreDirectory stores={[cedar, birch]} />)
    const search = screen.getByRole('searchbox', { name: 'Search stores' })
    const status = screen.getByRole('combobox', { name: 'Store status' })
    const issues = screen.getByRole('combobox', { name: 'Store issues' })
    fireEvent.change(search, { target: { value: ' INVITE@BIRCH ' } })
    expect(screen.getByText(birch.name)).toBeVisible()
    expect(screen.queryByText(cedar.name)).toBeNull()
    fireEvent.change(search, { target: { value: birch.slug } })
    fireEvent.change(issues, { target: { value: 'klaviyo' } })
    expect(screen.getByText(birch.name)).toBeVisible()
    fireEvent.change(status, { target: { value: 'active' } })
    expect(screen.getByText('No stores match your filters.')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByText(cedar.name)).toBeVisible()
    expect(screen.getByText(birch.name)).toBeVisible()
  })

  it('sorts and pages store rows, then returns to the first page when filtering', () => {
    const stores = Array.from({ length: 26 }, (_, i) => ({
      ...cedar,
      id: String(i),
      name: `Store ${String(26 - i).padStart(2, '0')}`
    }))
    render(<StoreDirectory stores={stores} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort stores' }), {
      target: { value: 'name' }
    })
    expect(screen.getByText('1–25 of 26')).toBeVisible()
    expect(screen.queryByText('Store 26')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText('Store 26')).toBeVisible()
    expect(screen.queryByText('Store 01')).toBeNull()
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'Store 01' }
    })
    expect(screen.getByText('Store 01')).toBeVisible()
    expect(screen.queryByRole('navigation', { name: 'Store pages' })).toBeNull()
  })

  it('scopes shortcuts and edits to the store chosen in the table', () => {
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '')
    }
    render(<StoreDirectory stores={[cedar, birch]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Manage Birch House' }))
    const dialog = within(screen.getByRole('dialog', { name: birch.name }))
    for (const [label, section] of [
      ['Usage & billing', 'billing'],
      ['Connections', 'connections'],
      ['People & support', 'people'],
      ['Activity & notes', 'activity']
    ] as const) {
      expect(dialog.getByRole('link', { name: label })).toHaveAttribute(
        'href',
        `/admin/clients/${birch.id}?section=${section}`
      )
    }
    expect(dialog.getByLabelText('Store name')).toHaveValue(birch.name)
    expect(dialog.getByLabelText('State')).toHaveValue('paused')
  })
})
