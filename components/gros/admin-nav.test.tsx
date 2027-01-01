import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/features/auth/presentation/actions', () => ({
  signOut: vi.fn(async () => undefined)
}))
import { AdminLoadingPage, AdminPage, AdminSidebar } from './admin-nav'

afterEach(cleanup)

describe('the admin sidebar (UI-ADM-2)', () => {
  it('lists the admin areas in groups, the current one marked, and no Ask GROS or Settings', () => {
    render(<AdminSidebar current="inbox" />)
    const nav = within(screen.getByRole('navigation', { name: 'Admin' }))
    expect(
      nav
        .getAllByRole('link')
        .map((l) => [l.textContent, l.getAttribute('href')])
    ).toEqual([
      ['Dashboard', '/admin/dashboard'],
      ['Stores', '/admin/clients'],
      ['New clients', '/admin/new-clients'],
      ['Users', '/admin/users'],
      ['Plans and billing', '/admin/plans'],
      ['Competitor inbox', '/admin/inbox'],
      ['Email library', '/admin/templates?view=email-library'],
      ['Design packs', '/admin/design-packs'],
      ['Flow templates', '/admin/flow-templates'],
      ['Templates', '/admin/templates'],
      ['Popups', '/admin/popups'],
      ['Sequence cards', '/admin/sequences'],
      ['Autopilot', '/admin/autopilot'],
      ['Prompt library', '/admin/prompts'],
      ['Operations', '/admin/operations'],
      ['AI cost', '/admin/ai'],
      ['Klaviyo health', '/admin/klaviyo'],
      ['Admin log', '/admin/log'],
      ['Admin team', '/admin/team']
    ])
    expect(
      nav.getAllByRole('list').map((l) => l.getAttribute('aria-labelledby'))
    ).toEqual([
      'admin-nav-overview',
      'admin-nav-customers',
      'admin-nav-content',
      'admin-nav-system'
    ])
    const here = nav.getByRole('link', { name: 'Competitor inbox' })
    expect(here).toHaveAttribute('aria-current', 'page')
    expect(here.className).toContain('bg-[var(--lime)]')
    expect(nav.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute(
      'aria-current'
    )
    expect(screen.queryByRole('link', { name: /^Ask / })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Settings' })).toBeNull()
    // Not a member of any workspace: no way to one.
    expect(screen.queryByRole('link', { name: 'Open workspace' })).toBeNull()
    const logOut = screen.getByRole('button', { name: 'Log out' })
    expect(logOut).toHaveAttribute('type', 'submit')
    expect(logOut.closest('form')).not.toBeNull()
  })

  it('opens the workspace when the admin is also a member', () => {
    render(<AdminSidebar current="dashboard" member />)
    expect(
      screen.getByRole('link', { name: 'Open workspace' })
    ).toHaveAttribute('href', '/home')
  })

  it('wraps a page in the GROS tokens with the skip link, the title and one main', () => {
    const { container } = render(
      <AdminPage current="operations" title="Operations">
        <p>Cards</p>
      </AdminPage>
    )
    expect(container.firstElementChild).toHaveClass('gros', 'urbanist-variable')
    expect(
      screen.getByRole('heading', { level: 1, name: 'Operations' })
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 }).parentElement).toHaveClass(
      'sr-only'
    )
    expect(screen.getByRole('main')).toHaveTextContent('Cards')
    expect(screen.getAllByRole('link')[0]).toHaveTextContent('Skip to content')
    expect(container.querySelectorAll('main')).toHaveLength(1)
  })

  it('draws the sidebar and what opens while loading, with no main', () => {
    const { container } = render(
      <AdminLoadingPage
        current="operations"
        title="Operations"
        words="Opening Operations"
      />
    )
    expect(screen.getByText('Opening Operations')).toHaveAttribute(
      'aria-live',
      'polite'
    )
    expect(container.querySelector('main')).toBeNull()
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull()
    expect(
      within(screen.getByRole('navigation', { name: 'Admin' })).getByRole(
        'link',
        { name: 'Operations' }
      )
    ).toHaveAttribute('aria-current', 'page')
  })
})
