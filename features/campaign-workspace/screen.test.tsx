import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CampaignReplyContext } from './reply-context'
const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  reply: vi.fn(),
  search: vi.fn()
}))
vi.mock('./design-search', () => ({ searchCampaignDesigns: mocks.search }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mocks.replace })
}))
vi.mock('@/components/gros/nav', () => ({
  AppPage: ({
    children,
    title
  }: {
    children: React.ReactNode
    title: string
  }) => (
    <main>
      <h1>{title}</h1>
      {children}
    </main>
  )
}))
vi.mock('@/features/gros/screen', () => ({ ProposalsCard: () => null }))
vi.mock('@/features/gros/conversation', () => ({
  Conversation: ({ intro }: { intro?: React.ReactNode }) => (
    <CampaignReplyContext.Provider value={mocks.reply}>
      {intro}
    </CampaignReplyContext.Provider>
  )
}))
import { CampaignScreen } from './screen'
import { CampaignChatUi } from './chat-ui'
import type { CampaignPageData } from './data'
import type { AskView } from '@/features/gros/read-model'

const data: CampaignPageData = {
  today: '2026-12-08',
  month: '2026-12',
  timezone: 'America/New_York',
  owner: true,
  error: null,
  holidays: {
    country: 'US',
    countrySource: 'saved',
    dates: [
      {
        date: '2026-12-25',
        name: 'Christmas Day',
        kind: 'holiday',
        source: 'calendar',
        leadDays: 14,
        emailsFrom: '2026-12-11'
      }
    ]
  },
  references: [],
  cards: [
    {
      id: 'scheduled',
      title: 'Collection launch',
      channel: 'email_design',
      state: 'scheduled',
      date: '2026-12-15',
      time: '10:00',
      subject: 'The collection is here',
      html: '<h1>Real saved design</h1>',
      text: null,
      href: '/plan/email/scheduled'
    },
    {
      id: 'draft',
      title: 'Founder note',
      channel: 'email_text',
      state: 'ready',
      date: '2026-12-16',
      time: null,
      subject: 'A note from us',
      html: null,
      text: 'The full saved founder letter.',
      href: '/plan/email/draft'
    },
    {
      id: 'sms',
      title: 'Launch reminder',
      channel: 'sms',
      state: 'draft',
      date: null,
      time: null,
      subject: null,
      html: null,
      text: 'Your early access starts now.',
      href: '/gros/work/sms',
      chat: 'chat'
    }
  ]
}
const chat: AskView = {
  kind: 'ready',
  owner: true,
  chats: [],
  open: null,
  missing: false,
  campaigns: [],
  references: []
}
beforeEach(() => {
  vi.clearAllMocks()
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(cleanup)
describe('Campaigns workspace', () => {
  it('opens the full date from calendar overflow and shows sent results in the list', () => {
    const scheduled = data.cards[0]!
    const sameDay = {
      ...data,
      cards: [
        scheduled,
        { ...scheduled, id: 'second', title: 'Afternoon offer', time: '14:00' },
        {
          ...scheduled,
          id: 'sent-email',
          title: 'Morning email',
          state: 'sent' as const,
          time: '09:00',
          klaviyoCampaignId: 'Campaign01',
          results: {
            currency: 'USD',
            revenue: 1284,
            orders: 19,
            openRate: 0.412,
            clickRate: 0.031,
            recipients: 4086,
            readAt: null
          }
        }
      ]
    }
    render(<CampaignScreen data={sameDay} chat={chat} initial={null} />)
    fireEvent.click(screen.getByRole('button', { name: '+1 campaigns' }))
    expect(screen.queryByRole('region', { name: 'Month calendar' })).toBeNull()
    const table = screen.getByRole('table', { name: 'Campaign list' })
    const rows = within(table).getAllByRole('row')
    expect(
      rows.slice(1).map((row) => within(row).getByRole('button').textContent)
    ).toEqual(['Morning email', scheduled.title, 'Afternoon offer'])
    fireEvent.click(
      within(table).getByRole('button', { name: 'Morning email' })
    )
    const detail = screen.getByRole('dialog', { name: 'Morning email' })
    expect(within(detail).getByText('$1,284.00')).toBeInTheDocument()
    expect(
      within(detail).getByRole('link', { name: 'View full results' })
    ).toHaveAttribute('href', '/results/campaigns/Campaign01')
    expect(
      within(detail).queryByRole('button', { name: 'Schedule campaign' })
    ).toBeNull()
  })
  it('opens a one-message conversation from New and keeps the chosen brief', () => {
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    fireEvent.click(screen.getByRole('button', { name: /^New$/ }))
    const choices = screen.getByRole('group', { name: 'New campaign options' })
    expect(
      within(choices).getByRole('button', { name: 'A sequence' })
    ).toBeInTheDocument()
    expect(
      within(choices).getByRole('button', { name: 'Steal an email' })
    ).toBeInTheDocument()
    fireEvent.click(
      within(choices).getByRole('button', { name: 'One message' })
    )
    const dialog = screen.getByRole('dialog', { name: 'Pick a campaign' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Gift cards' }))
    expect(
      within(dialog).getByLabelText('What do you want to send?')
    ).toHaveValue('Gift cards')
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Plan with GROS' })
    )
    expect(mocks.reply).toHaveBeenCalledWith(
      expect.stringContaining('My brief: Gift cards')
    )
  })
  it('separates scheduled, ready unscheduled and draft campaigns and shows real message/design previews', () => {
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    expect(
      screen.getByRole('heading', { name: 'Campaigns' })
    ).toBeInTheDocument()
    expect(
      within(
        screen.getByRole('region', { name: 'Scheduled campaigns' })
      ).getByRole('button', { name: /Collection launch/ })
    ).toBeInTheDocument()
    const drafts = screen.getByRole('region', { name: 'Draft campaigns' })
    expect(within(drafts).getByText('Ready · unscheduled')).toBeInTheDocument()
    expect(
      within(drafts).getByText('The full saved founder letter.')
    ).toBeInTheDocument()
    expect(
      within(drafts).getByText('Your early access starts now.')
    ).toBeInTheDocument()
    expect(screen.getByTitle('Collection launch design')).toHaveAttribute(
      'sandbox',
      ''
    )
    fireEvent.click(screen.getByRole('button', { name: 'SMS' }))
    expect(within(drafts).queryByText('Founder note')).not.toBeInTheDocument()
    expect(within(drafts).getByText('Launch reminder')).toBeInTheDocument()
  })
  it.each([
    ['Product drop', 'product-drop', 'Drop day', '2026-12-15'],
    ['Restock', 'restock', 'Restock day', '2026-12-13'],
    ['Collection launch', 'collection-launch', 'Launch day', '2026-12-15'],
    ['Sale or event', 'sale-event', 'Sale starts', '2026-12-11']
  ])(
    'walks the %s sequence from intensity to a GROS brief',
    (name, id, anchor, firstDate) => {
      render(<CampaignScreen data={data} chat={chat} initial={null} />)
      const section = screen.getByRole('region', { name: 'Launch a sequence' })
      fireEvent.click(
        within(section).getByRole('button', { name: new RegExp(name) })
      )
      const dialog = screen.getByRole('dialog', {
        name: 'Launch a campaign sequence'
      })
      expect(mocks.replace).toHaveBeenCalledWith(
        expect.stringContaining(`purpose=${id}`),
        { scroll: false }
      )
      const steps = within(dialog).getByRole('navigation', {
        name: 'Sequence steps'
      })
      expect(
        within(steps).getByRole('button', { name: /Intensity/ })
      ).toHaveAttribute('aria-current', 'step')
      fireEvent.click(within(dialog).getByRole('radio', { name: /Aggressive/ }))
      fireEvent.click(within(dialog).getByRole('button', { name: /Continue/ }))
      // The first send lands today at the latest, so nothing is skipped.
      expect(within(dialog).getByLabelText(anchor)).toHaveValue(firstDate)
      fireEvent.click(within(dialog).getByRole('button', { name: /Continue/ }))
      if (within(steps).queryByRole('button', { name: /Designs/ }))
        fireEvent.click(
          within(dialog).getByRole('button', { name: /Continue/ })
        )
      fireEvent.click(
        within(dialog).getByRole('button', { name: /Set up with GROS/ })
      )
      expect(mocks.reply).toHaveBeenCalledWith(
        expect.stringContaining(`Set up a ${name} sequence`)
      )
      expect(mocks.reply).toHaveBeenCalledWith(
        expect.stringContaining('Intensity: Aggressive')
      )
      expect(mocks.reply).not.toHaveBeenCalledWith(
        expect.stringContaining('skipped')
      )
      fireEvent.click(
        within(dialog).getByRole('button', { name: 'Close campaign planner' })
      )
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    }
  )
  it('finds any sequence in the library by search or category', () => {
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    const section = screen.getByRole('region', { name: 'Launch a sequence' })
    fireEvent.change(
      within(section).getByRole('searchbox', { name: 'Search sequences' }),
      { target: { value: 'valentine' } }
    )
    expect(
      within(section).getByRole('button', { name: /Valentine’s Day/ })
    ).toBeInTheDocument()
    expect(
      within(section).queryByRole('button', { name: /Restock/ })
    ).not.toBeInTheDocument()
    fireEvent.click(within(section).getByRole('button', { name: 'Holidays' }))
    expect(
      within(section).getByRole('button', { name: /Mother’s Day/ })
    ).toBeInTheDocument()
  })
  it('carries a searched design into the single-campaign GROS conversation', async () => {
    const id = '11111111-1111-4111-8111-111111111111'
    mocks.search.mockResolvedValue({
      items: [
        {
          id,
          subject: 'Drop inspiration',
          source: 'Fixture brand',
          channel: 'email_design',
          html: '<h1>Original design</h1>',
          text: ''
        }
      ],
      error: null
    })
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Search campaign designs' }),
      { target: { value: 'Product drop' } }
    )
    fireEvent.click(screen.getByRole('button', { name: 'Find designs' }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Use this design' })
    )
    const dialog = screen.getByRole('dialog', { name: 'Pick a campaign' })
    expect(
      within(dialog).getByText(/Your chosen library design is attached/)
    ).toBeInTheDocument()
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Plan with GROS' })
    )
    expect(mocks.reply).toHaveBeenCalledWith(
      expect.stringContaining(`My chosen authorized reference: ${id}`)
    )
    expect(mocks.replace).toHaveBeenCalledWith(
      expect.stringContaining(`reference=${id}`),
      { scroll: false }
    )
  })
  it('opens a holiday as single-day planning and includes its real date', () => {
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Christmas Day' }))
    expect(screen.getByLabelText('Send date')).toHaveValue('2026-12-25')
    fireEvent.click(screen.getByRole('button', { name: 'Plan with GROS' }))
    expect(mocks.reply).toHaveBeenCalledWith(
      expect.stringContaining('one campaign on 2026-12-25')
    )
  })
  it('renders model-provided selectors as text and submits the selected values', () => {
    render(
      <CampaignChatUi
        ui={{
          type: 'choices',
          question: 'Choose a direction',
          fields: [
            { label: 'Launch type', options: ['Product drop', 'Restock'] }
          ]
        }}
        reply={mocks.reply}
      />
    )
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'Restock' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(mocks.reply).toHaveBeenCalledWith('Launch type: Restock')
  })
})
