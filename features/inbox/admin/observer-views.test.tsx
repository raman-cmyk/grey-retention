import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./actions', () => ({ inboxAdminAction: vi.fn() }))
import { observerAlias } from '../addresses'
import type { DirectoryBrand } from './data'
import type { ObserverStatus } from './observer-status'
import {
  checkProblem,
  ObserverSourceCard,
  SheetBrandDirectory,
  sheetDirectory
} from './observer-views'

afterEach(cleanup)

const held: DirectoryBrand = {
  id: '00000000-0000-4000-8000-000000000b01',
  domain: 'taylorstitch.com',
  name: 'Taylor Stitch',
  niche: 'apparel',
  aliasSlug: 'observer-0123456789abcdef01234567',
  address: null,
  subscription: 'subscribed',
  lastEmailAt: '2026-12-01T15:00:00Z',
  emails: 3,
  senders: [],
  sample: false
}
const sample: DirectoryBrand = {
  ...held,
  id: '00000000-0000-4000-8000-000000000b02',
  domain: 'juniper.example',
  name: 'Juniper',
  aliasSlug: 'juniper',
  sample: true
}
const downgraded: DirectoryBrand = {
  ...held,
  id: '00000000-0000-4000-8000-000000000b03',
  domain: 'old.com',
  name: 'Old Brand',
  niche: null
}

const status = (over: Partial<ObserverStatus> = {}): ObserverStatus => ({
  sheet: {
    state: 'read',
    brands: [
      { domain: 'taylorstitch.com', approved: 16, imported: 3 },
      { domain: 'puravidabracelets.com', approved: 2, imported: 0 }
    ]
  },
  check: {
    at: '2026-12-04T09:52:25Z',
    error: null,
    notFound: null,
    more: true
  },
  ...over
})

describe('sheetDirectory (GROS-OBS-002)', () => {
  it('lists every Sheet brand by itself, real brands GROS holds, never a sample brand', () => {
    const rows = sheetDirectory(status(), [held, sample, downgraded])
    expect(
      rows.map((r) => [r.domain, r.approved, r.imported, r.inGros])
    ).toEqual([
      ['taylorstitch.com', 16, 3, true],
      ['puravidabracelets.com', 2, 0, false],
      ['old.com', 0, 0, true]
    ])
    // A brand not in GROS yet gets the +alias the inbox will give it, so a
    // niche saved now lands on the same brand.
    expect(rows[1]).toMatchObject({
      name: 'puravidabracelets.com',
      aliasSlug: observerAlias('puravidabracelets.com'),
      niche: null
    })
    expect(rows[0]).toMatchObject({
      name: 'Taylor Stitch',
      aliasSlug: held.aliasSlug,
      niche: 'apparel'
    })
  })

  it('keeps the brands GROS holds when the Sheet cannot be read', () => {
    expect(
      sheetDirectory(status({ sheet: { state: 'failed' } }), [
        held,
        sample
      ]).map((r) => r.domain)
    ).toEqual(['taylorstitch.com'])
  })
})

describe('SheetBrandDirectory', () => {
  it('shows the counts and a niche picker on every row, and nothing to subscribe by hand', () => {
    render(
      <SheetBrandDirectory rows={sheetDirectory(status(), [held, sample])} />
    )
    const list = screen.getByRole('list', {
      name: 'Brands from the Observer Sheet'
    })
    const rows = within(list).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('16 approved in the Sheet')
    expect(rows[0]).toHaveTextContent('3 in GROS')
    expect(rows[0]).toHaveTextContent('Niche Apparel')
    expect(rows[1]).toHaveTextContent('Not in GROS yet')
    expect(rows[1]).toHaveTextContent('Niche not set')
    expect(
      within(rows[1]).getByRole('button', {
        name: 'Save niche: puravidabracelets.com'
      })
    ).toBeInTheDocument()
    expect(screen.queryByText(/Subscribe with/)).toBeNull()
  })

  it('says where brands come from when there are none', () => {
    render(<SheetBrandDirectory rows={[]} />)
    expect(
      screen.getByText(/appear once an email is approved in the Sheet/)
    ).toBeInTheDocument()
  })
})

describe('ObserverSourceCard', () => {
  it('counts what the Sheet approves against what GROS holds', () => {
    render(<ObserverSourceCard status={status()} />)
    expect(
      screen.getByText(/18 emails approved in the Sheet \(2 brands\)/)
    ).toHaveTextContent('In GROS: 3. 15 still to come')
    expect(screen.getByText(/Last Gmail check: 4 Dec/)).toHaveTextContent(
      'continues on the next run'
    )
    expect(screen.getByText('Importing')).toBeInTheDocument()
  })

  it('tells the owner what to change when Gmail hides All Mail, and what was not found', () => {
    render(
      <ObserverSourceCard
        status={status({
          check: {
            at: '2026-12-04T09:52:25Z',
            error: 'observer_all_mail_hidden',
            notFound: 0,
            more: false
          }
        })}
      />
    )
    expect(screen.getByText(/tick “Show in IMAP” for All Mail/)).toBeVisible()
    expect(screen.getByText('Needs you')).toBeInTheDocument()
    cleanup()
    render(
      <ObserverSourceCard
        status={status({
          check: { at: null, error: null, notFound: 4, more: true }
        })}
      />
    )
    expect(
      screen.getByText(/4 approved emails were not in the Observer Gmail/)
    ).toBeInTheDocument()
    expect(screen.getByText(/Last Gmail check: not yet/)).toBeInTheDocument()
  })

  it('says so when nothing is approved, or the Sheet cannot be read', () => {
    render(
      <ObserverSourceCard
        status={status({ sheet: { state: 'read', brands: [] } })}
      />
    )
    expect(screen.getByText(/No email is approved yet/)).toBeInTheDocument()
    cleanup()
    render(
      <ObserverSourceCard status={status({ sheet: { state: 'failed' } })} />
    )
    expect(
      screen.getByText(/could not read the Observer Sheet just now/)
    ).toBeInTheDocument()
  })

  it('never shows a provider message, only fixed words or the code', () => {
    expect(checkProblem('imap_auth_failed')).toMatch(/INBOX_IMAP_USER/)
    expect(checkProblem('something_new')).toBe(
      'The last check stopped (something_new). The next run tries again.'
    )
  })
})
