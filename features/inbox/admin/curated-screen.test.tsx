import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('./curated-refresh', () => ({ CuratedRefresh: () => null }))
vi.mock('./curated-actions', () => ({
  saveCuratedNiche: vi.fn(async () => ({}))
}))
vi.mock('./actions', () => ({ inboxAdminAction: vi.fn(async () => ({})) }))
vi.mock('@/features/inspiration/original-email-preview', () => ({
  OriginalEmailPreview: ({ title }: { title: string }) => (
    <button>View original: {title}</button>
  )
}))
import { CuratedInboxScreen } from './curated-screen'
import { curatedSelection } from './curated-model'
import type { CuratedAdminData } from './curated-data'
afterEach(cleanup)
const data = (): CuratedAdminData => ({
  sheetUrl: 'https://docs.google.com/spreadsheets/d/example/edit',
  brands: [
    {
      id: 'new',
      domain: 'newbrand.com',
      name: 'New brand',
      captureId: null,
      niche: null,
      emails: 0,
      lastEmailAt: null
    },
    {
      id: 'existing',
      domain: 'northwind.com',
      name: 'Northwind',
      captureId: 'cap',
      niche: 'apparel',
      emails: 1,
      lastEmailAt: '2026-12-01T12:00:00Z'
    }
  ],
  emails: [],
  totalEmails: 1,
  matchingEmails: 1,
  requests: [],
  collector: {
    inbox: 'gmail',
    address: 'capture@gmail.com',
    reason: null,
    observer: true,
    lastReadAt: '2026-12-01T12:00:00Z',
    lastError: null,
    pausedUntil: null
  }
})
describe('clean competitor admin', () => {
  it('shows an approved Exemplary brand without a website and explains an unconnected manual mailbox', () => {
    const d = data()
    d.brands.push({
      id: 'manual-unresolved',
      domain: '',
      name: 'Unresolved brand',
      captureId: null,
      niche: null,
      emails: 0,
      lastEmailAt: null
    })
    d.manualConnected = false
    render(<CuratedInboxScreen data={d} selection={curatedSelection({})} />)
    expect(
      screen.getByRole('heading', { name: 'Exemplary brands' })
    ).toBeInTheDocument()
    expect(screen.getByText('Unresolved brand')).toBeInTheDocument()
    expect(screen.getByText('Website missing in Sheet')).toBeInTheDocument()
    expect(
      screen.queryByRole('combobox', { name: 'Niche for Unresolved brand' })
    ).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'manual signup mailbox is not connected'
    )
  })
  it('opens with brand and niche management, without sender backlog or technical sections', () => {
    render(
      <CuratedInboxScreen data={data()} selection={curatedSelection({})} />
    )
    const table = screen.getByRole('table')
    expect(
      within(table).getByRole('combobox', { name: 'Niche for New brand' })
    ).toHaveValue('')
    expect(
      within(table).getByRole('combobox', { name: 'Niche for Northwind' })
    ).toHaveValue('apparel')
    expect(
      within(table).getByRole('button', { name: 'Save niche: New brand' })
    ).toBeInTheDocument()
    expect(screen.getByText('Waiting for emails')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Emails (1)' })).toHaveAttribute(
      'href',
      '/admin/inbox?view=emails'
    )
    for (const name of [
      'Add a brand',
      'Senders',
      'Needs a person',
      'Block library',
      'Latest competitor emails'
    ])
      expect(screen.queryByRole('heading', { name })).toBeNull()
    expect(screen.queryByText(/INBOX_IMAP|sender domains/i)).toBeNull()
  })
  it('shows only brands needing a niche when filtered', () => {
    render(
      <CuratedInboxScreen
        data={data()}
        selection={curatedSelection({ niche: 'missing' })}
      />
    )
    expect(
      screen.getByRole('combobox', { name: 'Niche for New brand' })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('combobox', { name: 'Niche for Northwind' })
    ).toBeNull()
  })
  it('gives email previews their own view with management tools disclosed on demand', () => {
    const d = data()
    d.emails = [
      {
        id: 'email',
        subject: 'Launch',
        brand: 'Northwind',
        domain: 'northwind.com',
        sender: null,
        receivedAt: '2026-12-01T12:00:00Z',
        sample: false,
        format: 'design',
        rule: 'design',
        corrected: false,
        removed: false,
        pick: null,
        original: { html: '<p>Original</p>', format: 'design' }
      }
    ]
    render(
      <CuratedInboxScreen
        data={d}
        selection={curatedSelection({ view: 'emails' })}
      />
    )
    expect(
      screen.getByRole('button', { name: 'View original: Launch' })
    ).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
    expect(
      screen.getByText('Manage email').closest('details')
    ).not.toHaveAttribute('open')
  })
})
