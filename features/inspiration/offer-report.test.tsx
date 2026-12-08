import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest'
import {
  installDialogPolyfill,
  pressEscapeOn
} from '@/tests/helpers/dialog-polyfill'
import { OfferReport } from './offer-report'
import { emailOffers, offerInventory } from './offers'

const m = vi.hoisted(() => ({ preview: vi.fn() }))
vi.mock('./actions', () => ({ previewOfferEmail: m.preview }))
const now = Date.parse('2026-12-09T12:00:00Z')
const source = (id: string, subject: string) => ({
  id,
  subject,
  receivedAt: '2026-12-08T12:00:00Z',
  facts: null,
  offers: emailOffers({ subject })
})
const inventory = offerInventory(
  [
    source('a', '25% off'),
    source('b', '25% off'),
    source('c', 'Save $15'),
    source('d', 'Free shipping'),
    source('e', 'Free gift'),
    source('f', '2 for $30')
  ],
  now
)
beforeAll(() => installDialogPolyfill())
afterEach(cleanup)
beforeEach(() => {
  vi.clearAllMocks()
  m.preview.mockResolvedValue({
    ok: true,
    email: {
      id: 'a',
      subject: '25% off',
      at: '2026-12-08T12:00:00Z',
      html: '<p>Saved original</p>',
      text: 'Saved text'
    }
  })
})

describe('Offer report experience', () => {
  it('shows meaningful totals, all offers on demand and expandable email evidence', async () => {
    render(
      <OfferReport
        name="Northwind"
        domain="northwind.example"
        report={null}
        inventory={inventory}
        timezone="UTC"
      />
    )
    expect(
      screen.getByRole('heading', { name: /25% off.*most repeated offer/ })
    ).toBeInTheDocument()
    expect(screen.getByText('5 distinct offers')).toBeInTheDocument()
    expect(
      screen.queryByText('2 for $30', { exact: true, selector: 'summary p' })
    ).toBeNull()
    await userEvent.click(
      screen.getByRole('button', { name: 'Show all 5 offers' })
    )
    expect(
      screen.getByText('2 for $30', { exact: true, selector: 'summary p' })
    ).toBeInTheDocument()
    const first = screen
      .getByText('25% off', { exact: true, selector: 'summary p' })
      .closest('summary')!
    fireEvent.click(first)
    expect(
      screen.getByRole('list', { name: 'Emails mentioning 25% off' })
    ).toBeInTheDocument()
    expect(
      within(
        screen.getByRole('list', { name: 'Emails mentioning 25% off' })
      ).getAllByRole('button')
    ).toHaveLength(2)
  })

  it('opens an authorized original in an isolated dialog and closes with Escape', async () => {
    render(
      <OfferReport
        name="Northwind"
        domain="northwind.example"
        report={null}
        inventory={inventory}
        timezone="UTC"
      />
    )
    fireEvent.click(
      screen
        .getByText('25% off', { exact: true, selector: 'summary p' })
        .closest('summary')!
    )
    await userEvent.click(
      within(
        screen.getByRole('list', { name: 'Emails mentioning 25% off' })
      ).getAllByRole('button')[0]!
    )
    const dialog = screen.getByRole('dialog', { name: '25% off' })
    const frame = await within(dialog).findByTitle('Offer email: 25% off')
    expect(frame).toHaveAttribute('sandbox', '')
    expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer')
    expect(m.preview).toHaveBeenCalledWith({
      domain: 'northwind.example',
      id: 'a'
    })
    pressEscapeOn(dialog as HTMLDialogElement)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('shows source failures in the dialog and can retry', async () => {
    m.preview.mockResolvedValueOnce({ ok: false, error: 'Source unavailable.' })
    render(
      <OfferReport
        name="Northwind"
        domain="northwind.example"
        report={null}
        inventory={inventory}
        timezone="UTC"
      />
    )
    fireEvent.click(
      screen
        .getByText('25% off', { exact: true, selector: 'summary p' })
        .closest('summary')!
    )
    await userEvent.click(
      within(
        screen.getByRole('list', { name: 'Emails mentioning 25% off' })
      ).getAllByRole('button')[0]!
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Source unavailable.'
    )
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTitle('Offer email: 25% off')).toBeInTheDocument()
  })

  it('does not replace unavailable evidence with a zero-offer claim', () => {
    render(
      <OfferReport
        name="Northwind"
        domain="northwind.example"
        report={null}
        inventory={null}
        timezone="UTC"
      />
    )
    expect(screen.getByText(/offer list could not be read/)).toBeInTheDocument()
    expect(screen.queryByText('0 distinct offers')).toBeNull()
  })
})
