import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import type { AdminStore, KlaviyoHealth, StoreRow } from './data'
import type { StoreControls } from './store-controls-data'
import {
  StoreSetupCard,
  StoresSettingUp,
  nextForStore,
  setupSteps
} from './store-setup'

afterEach(cleanup)
const id = '00000000-0000-4000-8000-000000000101'
const at = '2027-01-01T10:00:00Z'
const store: AdminStore = {
  id,
  name: 'Cedar Lane',
  slug: 'cedar-lane',
  status: 'active',
  timezone: 'UTC',
  onboarding: 'complete',
  createdAt: at,
  updatedAt: at,
  members: [
    {
      id,
      profileId: id,
      email: 'owner@cedar.test',
      name: '',
      role: 'owner',
      status: 'active',
      accountActive: true,
      since: at,
      lastSignIn: at
    }
  ],
  invites: [],
  klaviyo: { status: 'active', checkedAt: at, missingScopes: [] },
  events: []
}
const controls: StoreControls = {
  storeId: id,
  brand: { name: 'Cedar', domain: 'c.test', revision: 2, approvedRevision: 2 },
  cycle: null,
  jobs: [],
  notes: []
}
const health: KlaviyoHealth[number] = {
  storeId: id,
  store: 'Cedar Lane',
  status: 'active',
  key: null,
  aiConnection: null,
  history: {
    state: 'ready',
    readAt: at,
    live: true,
    reason: null,
    sent: 4,
    flows: 2
  },
  lastFailure: null,
  drafts: { drafted: 0, refused: 0, lastRefusal: null }
}
const row: StoreRow = {
  id,
  name: 'Cedar Lane',
  slug: 'cedar-lane',
  status: 'active',
  timezone: 'UTC',
  onboarding: 'in_progress',
  createdAt: at,
  owner: 'owner@cedar.test',
  ownerInvite: null,
  members: 1,
  invites: 0,
  klaviyo: null,
  lastActivity: null
}

describe('what a store still misses (ADM-MENU-001)', () => {
  it('shows no card for a ready store', () => {
    const steps = setupSteps(store, controls, health)
    expect(steps.every((s) => s.done)).toBe(true)
    const { container } = render(<StoreSetupCard steps={steps} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('names an owner who never signed in, missing access and sample history', () => {
    const steps = setupSteps(
      {
        ...store,
        members: [{ ...store.members[0]!, lastSignIn: null }],
        klaviyo: { ...store.klaviyo!, missingScopes: ['flows:read'] }
      },
      controls,
      { ...health, history: { ...health.history!, live: false } }
    )
    expect(steps.slice(0, 3).map((s) => [s.done, s.detail])).toEqual([
      [false, 'owner@cedar.test has never signed in'],
      [false, 'The key misses access: flows:read'],
      [false, '4 sent campaigns and 2 flows, 1 Jan 2027 (sample data)']
    ])
    render(<StoreSetupCard steps={steps} />)
    expect(
      screen.getByRole('heading', { name: '3 of 5 setup steps left' })
    ).toBeInTheDocument()
  })

  it('never calls a failed read missing', () => {
    const steps = setupSteps(store, null, null)
    expect(steps.map((s) => s.done)).toEqual([true, true, null, null, true])
  })

  it('says what each new store waits for, and leaves out ready and paused ones', () => {
    expect(nextForStore({ ...row, owner: null })).toBe('Add an owner')
    expect(nextForStore({ ...row, owner: null, ownerInvite: 'a@b.test' })).toBe(
      'Owner accepts the invite'
    )
    expect(nextForStore({ ...row, klaviyo: 'active' })).toBe(
      'Finish onboarding'
    )
    render(
      <StoresSettingUp
        stores={[
          row,
          { ...row, id: id.replace('101', '102'), onboarding: 'complete' },
          { ...row, id: id.replace('101', '103'), status: 'paused' }
        ]}
      />
    )
    const rows = within(
      screen.getByRole('table', { name: 'Stores setting up' })
    ).getAllByRole('row')
    expect(rows).toHaveLength(2)
    expect(rows[1]).toHaveTextContent('Connect Klaviyo')
  })
})
