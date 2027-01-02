import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

vi.mock('./actions', () => ({
  addMember: vi.fn(),
  cancelAdminInvite: vi.fn(),
  changeAdmin: vi.fn(),
  changeInvite: vi.fn(),
  changeMember: vi.fn(),
  createStore: vi.fn(),
  inviteAdmin: vi.fn(),
  setUserStatus: vi.fn(),
  updateStore: vi.fn()
}))
import type { AdminTeam, StoreRow, UserRow } from './data'
import { StoresScreen } from './stores-screen'
import { TeamScreen } from './team-screen'
import { LogScreen, UsersScreen } from './users-screen'

afterEach(cleanup)

const me = '00000000-0000-4000-8000-000000000002'
const other = '00000000-0000-4000-8000-000000000009'
const team = (isSuper: boolean): AdminTeam => ({
  me,
  super: isSuper,
  admins: [
    {
      profileId: me,
      email: 'me@grey.test',
      name: 'Me',
      role: 'super_admin',
      active: true,
      since: null,
      lastSignIn: '2026-12-07T10:00:00Z'
    },
    {
      profileId: other,
      email: 'ops@grey.test',
      name: '',
      role: 'admin',
      active: true,
      since: null,
      lastSignIn: null
    }
  ],
  invites: []
})

describe('the admin team screen (ADM-CONSOLE)', () => {
  it('gives a super admin the invite and the changes, never on their own row', () => {
    render(<TeamScreen team={team(true)} />)
    expect(screen.getByText('Invite an admin')).toBeInTheDocument()
    const rows = within(
      screen.getByRole('table', { name: 'Admins' })
    ).getAllByRole('row')
    expect(rows[1]).toHaveTextContent('You')
    expect(within(rows[1]!).queryByRole('button')).toBeNull()
    expect(
      within(rows[2]!).getByRole('button', { name: /^Make super admin/ })
    ).toBeInTheDocument()
    expect(rows[2]).toHaveTextContent('Never')
  })

  it('gives a plain admin no way to change the team', () => {
    render(<TeamScreen team={team(false)} />)
    expect(screen.queryByText('Invite an admin')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('says when the team did not open', () => {
    render(<TeamScreen team={null} />)
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The admin team did not open'
    )
  })
})

describe('the stores screen (ADM-CONSOLE)', () => {
  it('lists every store on one grid with an Open link, the form closed', () => {
    const store: StoreRow = {
      id: '00000000-0000-4000-8000-000000000101',
      name: 'Cedar Lane',
      slug: 'cedar-lane',
      status: 'paused',
      timezone: 'UTC',
      onboarding: 'complete',
      createdAt: '2026-12-01T00:00:00Z',
      owner: null,
      ownerInvite: 'o@cedar.test',
      members: 0,
      invites: 1,
      klaviyo: null,
      lastActivity: null
    }
    render(<StoresScreen stores={[store]} />)
    const row = within(
      screen.getByRole('table', { name: 'Stores' })
    ).getAllByRole('row')[1]!
    expect(row).toHaveTextContent('o@cedar.test (invited)')
    expect(row).toHaveTextContent('0 + 1 invited')
    expect(row).toHaveTextContent('Not connected')
    expect(row).toHaveTextContent('Paused')
    expect(
      within(row).getByRole('link', { name: 'Open Cedar Lane' })
    ).toHaveAttribute('href', `/admin/clients/${store.id}`)
    expect(screen.getByLabelText('Store name')).not.toBeVisible()
  })
})

describe('the admin log screen (ADM-CONSOLE)', () => {
  it('shows each action in words and links its store', () => {
    render(
      <LogScreen
        rows={[
          {
            id: 7,
            at: '2026-12-07T21:00:00Z',
            action: 'member_added',
            actor: 'me@grey.test',
            storeId: '00000000-0000-4000-8000-000000000101',
            store: 'Cedar Lane',
            target: 'a@b.test',
            detail: { role: 'staff' }
          }
        ]}
      />
    )
    const row = within(
      screen.getByRole('table', { name: 'Admin log' })
    ).getAllByRole('row')[1]!
    expect(row).toHaveTextContent('7 Dec 2026, 21:00 UTC')
    expect(row).toHaveTextContent('Added a@b.test as Staff')
    expect(
      within(row).getByRole('link', { name: 'Cedar Lane' })
    ).toBeInTheDocument()
    // Fewer than a page: no Older link.
    expect(screen.queryByRole('link', { name: 'Older' })).toBeNull()
  })
})

describe('the users screen (ADM-MENU-001)', () => {
  const user = (n: number, more: Partial<UserRow>): UserRow => ({
    id: `00000000-0000-4000-8000-00000000000${n}`,
    email: `p${n}@grey.test`,
    name: '',
    status: 'active',
    verified: true,
    createdAt: '2027-01-01T10:00:00Z',
    lastSignIn: '2027-01-01T10:00:00Z',
    admin: null,
    stores: [],
    ...more
  })
  it('counts who never signed in and lists only them when asked, keeping the search', () => {
    render(
      <UsersScreen
        users={[user(1, {}), user(3, { lastSignIn: null })]}
        stores={[]}
        search="grey"
        show="never"
        isSuper={false}
        me={me}
      />
    )
    const never = screen.getByRole('link', { name: 'Never signed in 1' })
    expect(never).toHaveAttribute('href', '/admin/users?q=grey&show=never')
    expect(never).toHaveAttribute('aria-current', 'true')
    const rows = within(
      screen.getByRole('table', { name: 'Users' })
    ).getAllByRole('row')
    expect(rows).toHaveLength(2)
    expect(rows[1]).toHaveTextContent('p3@grey.test')
  })
})
