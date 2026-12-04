import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./actions', () => ({ inboxAdminAction: vi.fn() }))
import type { AdminEmail, Collector } from './competitors'
import {
  BestPicks,
  BrandRequests,
  CollectorCard,
  ObserverBrands,
  RecentEmails,
  SenderRegistry,
  collectorWords,
  missingWords
} from './competitor-views'
import type { ObserverBrandRow } from './observer-brands'
import type { DirectoryBrand } from './data'

afterEach(cleanup)

const region = (name: string) => screen.getByRole('region', { name })

const gmail: Collector = {
  inbox: 'gmail',
  address: 'collector@gmail.com',
  reason: null,
  observer: true,
  lastReadAt: '2026-12-04T09:05:00Z',
  lastError: null,
  pausedUntil: null
}

const email: AdminEmail = {
  id: '00000000-0000-4000-8000-000000000e01',
  subject: 'Thirty percent off',
  brand: 'Northwind Outdoor',
  domain: 'northwind.com',
  sender: 'news.northwind.com',
  receivedAt: '2026-11-20T10:00:00Z',
  sample: false,
  format: 'design',
  rule: 'design',
  corrected: false,
  removed: false,
  pick: null
}

const brand = (over: Partial<DirectoryBrand>): DirectoryBrand => ({
  id: '00000000-0000-4000-8000-000000000b01',
  domain: 'northwind.com',
  name: 'Northwind Outdoor',
  niche: 'apparel',
  aliasSlug: 'northwind',
  address: null,
  subscription: 'subscribed',
  lastEmailAt: null,
  emails: 0,
  senders: [],
  sample: false,
  ...over
})

describe('Collector inbox (GROS-INS-003)', () => {
  it('says which inbox is read, how the last read went, and never its login', () => {
    const now = Date.parse('2026-12-04T10:00:00Z')
    expect(collectorWords(gmail, now)).toEqual([
      'Gmail: collector@gmail.com',
      'Grey Observer’s Sheet decides which emails stores see: every email of a brand its people rate Exemplary',
      'Last read 4 Dec 2026, 09:05 UTC'
    ])
    expect(
      collectorWords(
        {
          ...gmail,
          lastError: 'auth',
          pausedUntil: '2026-12-04T15:00:00Z',
          observer: false
        },
        now
      ).slice(1)
    ).toEqual([
      'Grey Observer’s Sheet is off: only sample brands can be followed',
      'Last read 4 Dec 2026, 09:05 UTC',
      'Paused until 4 Dec 2026, 15:00 UTC after Gmail refused its login'
    ])
    expect(collectorWords({ ...gmail, lastError: 'timeout' }, now).at(-1)).toBe(
      'Last read failed (timeout)'
    )
  })

  it('offers Sync now unless the inbox is not set up', () => {
    render(<CollectorCard collector={gmail} />)
    expect(
      within(region('Collector inbox')).getByRole('button', {
        name: 'Sync now'
      })
    ).toBeInTheDocument()
    expect(region('Collector inbox')).toHaveTextContent('INBOX_IMAP_USER')
    cleanup()
    render(
      <CollectorCard
        collector={{
          ...gmail,
          inbox: 'unset',
          address: null,
          reason: 'INBOX_IMAP_USER must be the Gmail address of the inbox.',
          lastReadAt: null
        }}
      />
    )
    expect(region('Collector inbox')).toHaveTextContent(
      'Not set up: INBOX_IMAP_USER must be the Gmail address of the inbox.'
    )
    expect(screen.queryByRole('button', { name: 'Sync now' })).toBeNull()
  })
})

describe('Brands stores asked for (GROS-INS-003)', () => {
  it('shows each request with which stores asked, since when, and its approved emails', () => {
    render(
      <BrandRequests
        requests={[
          {
            captureId: 'c1',
            domain: 'asked.com',
            name: 'asked.com',
            status: 'pending',
            requestedAt: '2026-12-01T10:00:00Z',
            approved: 0,
            stores: [{ name: 'Cedar Lane', since: '2026-12-01T10:00:00Z' }]
          },
          {
            captureId: 'c2',
            domain: 'wild.com',
            name: 'Wild Paws',
            status: 'subscribed',
            requestedAt: null,
            approved: 4,
            stores: []
          }
        ]}
      />
    )
    const card = region('Brands stores asked for')
    expect(
      within(card).getByRole('heading', {
        name: 'Brands stores asked for (1 waiting)'
      })
    ).toBeInTheDocument()
    const rows = within(card).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent(
      'Requested 1 Dec 2026 · 0 approved emails · Followed by Cedar Lane (since 1 Dec 2026)'
    )
    expect(rows[0]).toHaveTextContent('Requested')
    expect(rows[1]).toHaveTextContent(
      'wild.com · Signed up · 4 approved emails'
    )
  })
})

describe('Latest competitor emails (GROS-INS-003)', () => {
  it('lets the team correct the type, pick with why and remove', () => {
    render(<RecentEmails emails={[email]} />)
    const tile = within(region('Latest competitor emails')).getByRole(
      'listitem'
    )
    expect(tile).toHaveTextContent(
      'Northwind Outdoor · Sent by news.northwind.com · 20 Nov 2026 · Design'
    )
    expect(within(tile).getByLabelText('Design or Text')).toHaveValue('rule')
    for (const name of [
      'Save type: “Thirty percent off”',
      'Save best pick: “Thirty percent off”',
      'Remove from Inspiration: “Thirty percent off”'
    ])
      expect(within(tile).getByRole('button', { name })).toBeInTheDocument()
    expect(
      within(tile).getByLabelText('Why it is a best pick (one sentence)')
    ).toBeRequired()
    expect(within(tile).queryByRole('button', { name: /Unpick/ })).toBeNull()
    expect(tile).toHaveTextContent('Make it a best pick')
  })

  it('says when the team set the same type as the rule', () => {
    render(<RecentEmails emails={[{ ...email, corrected: true }]} />)
    expect(region('Latest competitor emails')).toHaveTextContent(
      'Design (set by the team)'
    )
  })

  it('shows a correction, a pick and a removal, with Restore and no pick for a removed email', () => {
    render(
      <RecentEmails
        emails={[
          {
            ...email,
            format: 'text',
            corrected: true,
            pick: 'One offer, one button.'
          },
          {
            ...email,
            id: '00000000-0000-4000-8000-000000000e02',
            subject: 'Gone',
            removed: true
          }
        ]}
      />
    )
    const [picked, removed] = within(
      region('Latest competitor emails')
    ).getAllByRole('listitem')
    expect(picked).toHaveTextContent('Text (corrected; the rule says Design)')
    expect(picked).toHaveTextContent('Change why it is a best pick')
    expect(picked).toHaveTextContent('Best pick: One offer, one button.')
    expect(within(picked!).getByLabelText('Design or Text')).toHaveValue('text')
    expect(
      within(picked!).getByLabelText('Why it is a best pick (one sentence)')
    ).toHaveValue('One offer, one button.')
    expect(
      within(picked!).getByRole('button', { name: /^Unpick/ })
    ).toBeInTheDocument()
    expect(removed).toHaveTextContent('Removed from Inspiration')
    expect(
      within(removed!).getByRole('button', { name: 'Restore: “Gone”' })
    ).toBeInTheDocument()
    expect(
      within(removed!).queryByRole('button', { name: /best pick/ })
    ).toBeNull()
  })
})

describe('GROS best picks and senders (GROS-INS-003)', () => {
  it('lists the picks with why, each with Unpick', () => {
    render(
      <BestPicks
        picks={[
          {
            emailId: email.id,
            subject: 'Thirty percent off',
            brand: 'Northwind Outdoor',
            note: 'One offer, one button.',
            pickedAt: '2026-12-02T10:00:00Z',
            sample: false
          }
        ]}
      />
    )
    const row = within(region('GROS best picks')).getByRole('listitem')
    expect(row).toHaveTextContent(
      'Northwind Outdoor · Why: One offer, one button. · Picked 2 Dec 2026'
    )
    expect(
      within(row).getByRole('button', { name: 'Unpick: “Thirty percent off”' })
    ).toBeInTheDocument()
    cleanup()
    render(<BestPicks picks={[]} />)
    expect(region('GROS best picks')).toHaveTextContent('No best picks yet.')
  })

  it('lists every sender, and assigns one with waiting emails to a brand of its kind', () => {
    render(
      <SenderRegistry
        senders={[
          {
            sender: 'news.wild.com',
            emails: 3,
            waiting: 2,
            lastAt: '2026-12-03T10:00:00Z',
            brands: [],
            sample: false
          },
          {
            sender: 'mail.northwind.com',
            emails: 12,
            waiting: 0,
            lastAt: '2026-12-02T10:00:00Z',
            brands: ['Northwind Outdoor'],
            sample: false
          }
        ]}
        brands={[
          brand({}),
          brand({
            id: '00000000-0000-4000-8000-000000000b02',
            name: 'Juniper',
            domain: 'juniper.example',
            sample: true
          })
        ]}
      />
    )
    const [waiting, mapped] = within(region('Senders')).getAllByRole('listitem')
    expect(waiting).toHaveTextContent(
      '3 emails · 2 waiting for a brand · Last 3 Dec 2026 · No brand yet'
    )
    const choose = within(waiting!).getByLabelText('Brand for news.wild.com')
    expect(
      [...choose.querySelectorAll('option')].map((o) => o.textContent)
    ).toEqual(['Choose a brand', 'Northwind Outdoor (northwind.com)'])
    expect(mapped).toHaveTextContent('Goes to Northwind Outdoor')
    expect(within(mapped!).queryByRole('button')).toBeNull()
  })
})

describe('ObserverBrands (owner request, 4 Dec 2026)', () => {
  const held: ObserverBrandRow = {
    domain: 'skincare.example',
    name: 'Skincare Example',
    approved: 29,
    collected: 29,
    niche: 'beauty',
    aliasSlug: 'observer-abc',
    inGros: true
  }
  const waiting: ObserverBrandRow = {
    domain: 'bags.example',
    name: 'bags.example',
    approved: 10,
    collected: 0,
    niche: null,
    aliasSlug: 'observer-def',
    inGros: false
  }

  it('lists each Exemplary brand with its approved and read emails and a niche to save', () => {
    render(
      <ObserverBrands data={{ state: 'ready', brands: [held, waiting] }} />
    )
    const card = region('Brands rated Exemplary in the Observer Sheet')
    expect(
      within(card).getByRole('heading', {
        name: 'Brands rated Exemplary in the Observer Sheet (2)'
      })
    ).toBeTruthy()
    expect(
      within(card).getByText(/29 emails approved in the Sheet/)
    ).toBeTruthy()
    expect(within(card).getByText(/Not in GROS yet/)).toBeTruthy()
    expect(within(card).getByText(/0 read by GROS/)).toBeTruthy()
    // One niche picker per brand, saved with its domain and +alias.
    expect(
      within(card).getByRole('button', { name: 'Save niche: bags.example' })
    ).toBeTruthy()
    expect(
      within(card).getByRole('button', { name: 'Save niche: Skincare Example' })
    ).toBeTruthy()
    // The 10 emails not read yet, and what to do.
    expect(
      within(card).getByText(/10 approved emails are not read by GROS yet/)
    ).toBeTruthy()
  })

  it('says how many approved emails are missing, or nothing when all are in', () => {
    expect(missingWords({ state: 'ready', brands: [held] })).toBeNull()
    expect(
      missingWords({ state: 'ready', brands: [{ ...held, collected: 28 }] })
    ).toMatch(
      /^1 approved email is not read by GROS yet\..*Grey Observer’s Gmail\.$/
    )
    expect(missingWords({ state: 'off' })).toBeNull()
    expect(missingWords(null)).toBeNull()
  })

  it('says when the Observer source is off, or the Sheet or database cannot be read', () => {
    render(<ObserverBrands data={{ state: 'off' }} />)
    expect(screen.getByText(/OBSERVER_SOURCE=sheet/)).toBeTruthy()
    cleanup()
    render(<ObserverBrands data={{ state: 'unavailable' }} />)
    expect(screen.getByText(/could not be read just now/)).toBeTruthy()
    cleanup()
    render(<ObserverBrands data={{ state: 'ready', brands: [] }} />)
    expect(screen.getByText(/No brand is rated Exemplary/)).toBeTruthy()
    cleanup()
    // The database could not be read: no list, and how to try again.
    render(<ObserverBrands data={null} />)
    expect(
      screen.getByText(/What GROS holds of these brands could not be read/)
    ).toBeTruthy()
  })
})
