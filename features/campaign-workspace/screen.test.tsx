import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CampaignReplyContext } from './reply-context'
const mocks = vi.hoisted(() => ({ replace: vi.fn(), reply: vi.fn() }))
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
    ['Plan a month', 'month', 'Month'],
    ['Launch a campaign sequence', 'sequence', 'Launch date'],
    ['Pick a campaign', 'single', 'Send date']
  ])('opens %s in the same guided saved chat', (name, mode, field) => {
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    fireEvent.click(screen.getByRole('button', { name }))
    const dialog = screen.getByRole('dialog', { name })
    expect(within(dialog).getByLabelText(field)).toBeInTheDocument()
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Plan with GROS' })
    )
    expect(mocks.reply).toHaveBeenCalledWith(
      expect.stringContaining(
        mode === 'month'
          ? 'calendar month 2026-12'
          : mode === 'sequence'
            ? 'campaign sequence'
            : 'one campaign'
      )
    )
    expect(mocks.replace).toHaveBeenCalledWith(
      expect.stringContaining(`mode=${mode}`),
      { scroll: false }
    )
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Close campaign planner' })
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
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
