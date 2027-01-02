import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/features/auth/presentation/actions', () => ({
  signOut: vi.fn(async () => undefined)
}))
import { AdminLoadingPage, AdminPage, AdminSidebar } from './admin-nav'
import { AdminNavProvider, type AdminNavData } from './admin-nav-live'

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
      ['Support', '/admin/support'],
      ['Users', '/admin/users'],
      ['Plans and billing', '/admin/plans'],
      ['Competitor inbox', '/admin/inbox'],
      ['Email library', '/admin/templates?view=email-library'],
      ['Design packs', '/admin/design-packs'],
      ['Flow templates', '/admin/flow-templates'],
      ['Email blocks', '/admin/templates'],
      ['Popups', '/admin/popups'],
      ['Sequence cards', '/admin/sequences'],
      ['Autopilot', '/admin/autopilot'],
      ['Emails from GROS', '/admin/gros-emails'],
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
      null,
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

describe('what waits, and finding a page or store (ADM-MENU-001)', () => {
  const cedar = '00000000-0000-4000-8000-000000000101'
  const open = async (data: AdminNavData) => {
    await act(async () => {
      render(
        <AdminNavProvider data={Promise.resolve(data)}>
          <AdminSidebar current="dashboard" />
        </AdminNavProvider>
      )
    })
    return screen.getByRole('searchbox', { name: 'Find a page or store' })
  }

  it('counts what waits, and shows nothing for none or a failed read', async () => {
    await open({ support: 3, 'new-clients': 0, stores: [] })
    expect(
      screen.getByRole('link', { name: /^Support\s*3\s*waiting$/ })
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New clients' })).toHaveTextContent(
      /^New clients$/
    )
    cleanup()
    await open({ support: null, 'new-clients': null, stores: null })
    expect(screen.getByRole('link', { name: 'Support' })).toHaveTextContent(
      /^Support$/
    )
  })

  it('finds pages and stores by any part of the name, and Escape brings the menu back', async () => {
    const box = await open({
      support: 0,
      'new-clients': 0,
      stores: [{ id: cedar, name: 'Cedar Lane Plans' }]
    })
    // Enter with nothing typed must not leave the page.
    const opened = vi.fn((e: Event) => e.preventDefault())
    document.addEventListener('click', opened, { capture: true })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(opened).not.toHaveBeenCalled()
    fireEvent.change(box, { target: { value: 'plan' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(opened).toHaveBeenCalledTimes(1)
    expect((opened.mock.calls[0]![0].target as Element).textContent).toBe(
      'Plans and billingPage'
    )
    document.removeEventListener('click', opened, { capture: true })
    expect(screen.queryByRole('navigation', { name: 'Admin' })).toBeNull()
    expect(
      within(screen.getByRole('list', { name: 'Found' }))
        .getAllByRole('link')
        .map((l) => l.getAttribute('href'))
    ).toEqual(['/admin/plans', `/admin/clients/${cedar}`])
    expect(
      screen.getByRole('link', { name: 'Look for a person' })
    ).toHaveAttribute('href', '/admin/users?q=plan')
    fireEvent.change(box, { target: { value: 'zzz' } })
    expect(
      screen.getByText('No page or store has this name.')
    ).toBeInTheDocument()
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(
      screen.getByRole('navigation', { name: 'Admin' })
    ).toBeInTheDocument()
  })

  it('says when the stores could not be read', async () => {
    const box = await open({ support: 0, 'new-clients': 0, stores: null })
    fireEvent.change(box, { target: { value: 'cedar' } })
    expect(screen.getByText('Stores could not be read.')).toBeInTheDocument()
  })
})
