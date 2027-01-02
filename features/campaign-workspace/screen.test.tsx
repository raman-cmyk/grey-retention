import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import { addDays } from './playbooks'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CampaignReplyContext } from './reply-context'
const mocks = vi.hoisted(() => ({
  ask: vi.fn(),
  replace: vi.fn(),
  reply: vi.fn(),
  conversation: vi.fn(),
  setup: vi.fn(),
  setupCall: vi.fn(),
  remove: vi.fn(),
  refresh: vi.fn(),
  search: vi.fn(),
  topic: vi.fn(),
  holiday: vi.fn(),
  move: vi.fn(),
  moveStatus: vi.fn(),
  designs: vi.fn(),
  addCode: vi.fn(),
  makeCode: vi.fn()
}))
vi.mock('@/features/campaign-workspace/plan-approval-actions', () => ({
  approvePlan: vi.fn()
}))
vi.mock('./month-board-actions', () => ({
  saveMonthPlan: vi.fn(),
  planDesigns: vi.fn(async () => ({ designs: {} }))
}))
vi.mock('./sequence-designs', () => ({ sequenceDesigns: mocks.designs }))
vi.mock('./design-search', () => ({
  searchCampaignDesigns: mocks.search,
  searchHolidayDesigns: mocks.holiday,
  searchLikeDesigns: mocks.topic
}))
vi.mock('@/features/gros/agent-action', () => ({ askAssistant: mocks.ask }))
vi.mock('@/features/gros/workflow-actions', () => ({
  WorkflowActions: () => null
}))
vi.mock('@/features/brand-rules/actions', () => ({ answerRuleOffer: vi.fn() }))
vi.mock('@/features/offers/actions', () => ({
  addDiscountCode: mocks.addCode,
  makeDiscountCode: mocks.makeCode
}))
vi.mock('@/features/holidays/actions', () => ({
  addHolidayOnce: vi.fn(),
  addClosedDays: vi.fn()
}))
vi.mock('./setup-client', () => ({ setupCall: mocks.setupCall }))
vi.mock('./move-actions', () => ({
  moveCampaignAction: mocks.move,
  campaignMoveStatus: mocks.moveStatus
}))
vi.mock('./removal-actions', () => ({ campaignRemovalAction: mocks.remove }))
vi.mock('@/features/klaviyo-mirror/actions', () => ({
  syncKlaviyoCampaigns: async () => ({
    state: 'off',
    changed: 0,
    pulledAt: null
  })
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }),
  usePathname: () => '/plan'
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
  Conversation: (props: { intro?: React.ReactNode }) => {
    mocks.conversation(props)
    return (
      <CampaignReplyContext.Provider value={mocks.reply}>
        {props.intro}
      </CampaignReplyContext.Provider>
    )
  }
}))
vi.mock('./setup-panel', () => ({
  CampaignSetupPanel: (props: unknown) => {
    mocks.setup(props)
    return <div role="region" aria-label="Campaign setup" />
  }
}))
import { CampaignScreen } from './screen'
import { CampaignChatUi } from './chat-ui'
import type { CampaignPageData } from './data'
import {
  originalCards,
  sampleBrand,
  sequenceCards,
  sequenceShelf
} from './sequence-cards'
import type { AskView } from '@/features/gros/read-model'

const data: CampaignPageData = {
  today: '2026-12-08',
  closed: [],
  month: '2026-12',
  timezone: 'America/New_York',
  owner: true,
  klaviyoSync: null,
  deletedInKlaviyo: [],
  waitingPlans: [],
  stackedPlans: [],
  audiences: [],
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
  mocks.designs.mockResolvedValue({ found: [], pack: null })
  mocks.search.mockResolvedValue({ items: [], error: null })
  mocks.setupCall.mockResolvedValue({
    winners: [],
    connected: true,
    options: {
      timezone: 'UTC',
      products: [{ id: 'balm', title: 'Tallow Balm' }],
      audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }],
      offers: [{ code: 'WINTER10', percent: 10, expiresAt: '2027-01-31' }]
    }
  })
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(cleanup)
/** GROS-ASK-004: what GROS makes of his words, one made-up answer a message. */
function grosSays(...answers: { text: string; ui?: object }[]) {
  let turn = 0
  mocks.ask.mockImplementation(async () => ({
    chat: 'chat-1',
    turn: `turn-${++turn}`
  }))
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const at = Number(String(url).split('-').at(-1)) - 1
    const { text, ui } = answers[at]!
    return Response.json({
      id: `turn-${at + 1}`,
      chat: 'chat-1',
      status: 'succeeded',
      progress: '',
      canResume: false,
      body: JSON.stringify({
        format: 'gros-answer-v1',
        source: '',
        blocks: [{ type: 'text', text }],
        campaignUi: {
          type: 'email',
          products: [],
          offer: null,
          message: null,
          audience: null,
          date: null,
          time: null,
          ...ui
        }
      })
    })
  })
}
async function tellGros(dialog: HTMLElement, value: string) {
  fireEvent.change(within(dialog).getByLabelText('Message to GROS'), {
    target: { value }
  })
  await vi.waitFor(() =>
    expect(within(dialog).getByRole('button', { name: 'Send' })).toBeEnabled()
  )
  fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }))
}
const balmSale = {
  text: 'A winter sale, nice.',
  ui: {
    title: 'Winter sale',
    message: '10% off until Sunday.',
    format: 'design',
    design_words: ['winter sale', 'off'],
    ask: [
      { about: 'products', question: 'What goes on sale?', options: [] },
      { about: 'offer', question: 'Which code do they use?', options: [] },
      { about: 'date', question: 'Which day should it start?', options: [] }
    ]
  }
}

describe('Campaigns workspace', () => {
  it('asks the owner to approve his angles only while none is approved (ANGLE-002)', () => {
    const { rerender } = render(
      <CampaignScreen data={data} chat={chat} initial={null} approveAngles />
    )
    expect(
      screen.getByRole('link', { name: 'Approve your angles' })
    ).toHaveAttribute('href', '/brand/angles')
    expect(
      screen.getByRole('link', { name: 'Review scheduled campaigns' })
    ).toBeVisible()
    rerender(<CampaignScreen data={data} chat={chat} initial={null} />)
    expect(
      screen.queryByRole('link', { name: 'Approve your angles' })
    ).not.toBeInTheDocument()
  })

  it('offers deletion for eligible rows, requires confirmation and keeps sent campaigns visible', async () => {
    const eligible = { ...data.cards[0]!, removal: { kind: 'build' as const } }
    const sent = {
      ...data.cards[1]!,
      state: 'sent' as const,
      removal: { kind: 'build' as const }
    }
    mocks.remove.mockResolvedValue({ state: 'removed' })
    render(
      <CampaignScreen
        data={{ ...data, cards: [eligible, sent] }}
        chat={chat}
        initial={null}
        initialView="list"
      />
    )
    const list = within(screen.getByRole('region', { name: 'Campaign list' }))
    expect(
      list.queryByRole('button', { name: 'Delete Founder note' })
    ).not.toBeInTheDocument()
    fireEvent.click(
      list.getByRole('button', { name: 'Delete Collection launch' })
    )
    const confirm = within(
      screen.getByRole('dialog', { name: 'Delete campaign?' })
    )
    expect(
      confirm.getByText(/pull this campaign back in Klaviyo/)
    ).toBeVisible()
    expect(mocks.remove).not.toHaveBeenCalled()
    fireEvent.click(confirm.getByRole('button', { name: 'Delete campaign' }))
    await screen.findByRole('button', { name: /Founder note/ })
    expect(mocks.remove).toHaveBeenCalledWith({
      op: 'delete',
      id: 'scheduled',
      month: '2026-12',
      confirmed: true
    })
    await vi.waitFor(() =>
      expect(list.queryByText('Collection launch')).not.toBeInTheDocument()
    )
  })
  it('says the campaign was already deleted in Klaviyo when he deletes it here', async () => {
    const card = { ...data.cards[0]!, removal: { kind: 'build' as const } }
    mocks.remove.mockResolvedValue({ state: 'removed', gone: true })
    render(
      <CampaignScreen
        data={{ ...data, cards: [card] }}
        chat={chat}
        initial={null}
        initialView="list"
      />
    )
    const list = within(screen.getByRole('region', { name: 'Campaign list' }))
    fireEvent.click(
      list.getByRole('button', { name: 'Delete Collection launch' })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Delete campaign' }))
    expect(
      await screen.findByText(/already deleted in Klaviyo/)
    ).toHaveTextContent(
      'Collection launch was already deleted in Klaviyo, so it is deleted here too.'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await vi.waitFor(() =>
      expect(list.queryByText('Collection launch')).not.toBeInTheDocument()
    )
    expect(mocks.remove).toHaveBeenLastCalledWith({
      op: 'seen',
      id: card.id
    })
  })
  it('says why a campaign left the plan until the owner closes the note', async () => {
    mocks.remove.mockResolvedValue({ state: 'removed' })
    render(
      <CampaignScreen
        data={{
          ...data,
          deletedInKlaviyo: [
            { id: 'gone', title: 'Balm offer', date: '2026-12-30' }
          ]
        }}
        chat={chat}
        initial={null}
      />
    )
    const note = screen.getByText(/was deleted in Klaviyo/)
    expect(note).toHaveTextContent(
      'Balm offer (Dec 30) was deleted in Klaviyo, so it was deleted here too.'
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Close the note about Balm offer' })
    )
    expect(note).not.toBeInTheDocument()
    await vi.waitFor(() =>
      expect(mocks.remove).toHaveBeenCalledWith({ op: 'seen', id: 'gone' })
    )
  })
  it('opens a saved setup from its campaign row without a separate setups section', () => {
    const savedSetup = { ...data.cards[2]!, setupId: 'saved-setup' }
    render(
      <CampaignScreen
        data={{ ...data, cards: [savedSetup] }}
        chat={chat}
        initial={null}
        initialView="list"
      />
    )
    expect(
      screen.queryByRole('heading', { name: 'Your setups' })
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Launch reminder/ }))
    expect(mocks.setup).toHaveBeenLastCalledWith(
      expect.objectContaining({ resume: 'saved-setup' })
    )
  })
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
    const list = screen.getByRole('region', { name: 'Campaign list' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('$1,284 · 19 orders')
    expect(
      within(rows[0]!).getByRole('img', { name: 'Stage: Sent' })
    ).toBeVisible()
    expect(rows[1]).toHaveTextContent(scheduled.title)
    expect(
      within(rows[1]!).getByRole('img', { name: 'Stage: In Klaviyo' })
    ).toBeVisible()
    expect(rows[2]).toHaveTextContent('Afternoon offer')
    fireEvent.click(within(list).getByRole('button', { name: /Morning email/ }))
    const detail = screen.getByRole('dialog', { name: 'Morning email' })
    expect(within(detail).getByText('$1,284.00')).toBeInTheDocument()
    expect(within(detail).getByText('4,086')).toBeInTheDocument()
    expect(
      within(detail).getByText('Sent Tue, Dec 15 at 9:00 AM')
    ).toBeInTheDocument()
    expect(
      within(detail).queryByRole('button', { name: 'Schedule campaign' })
    ).toBeNull()
  })
  it('keeps an open preview on the same campaign when a sync shows it was sent', () => {
    const card = {
      id: 'klaviyo-M1',
      title: 'G | The jar review',
      subject: 'A customer rewrote the label',
      channel: 'email_design' as const,
      state: 'scheduled' as const,
      date: '2026-12-26',
      time: '17:11',
      html: null,
      text: null,
      href: 'https://www.klaviyo.com/campaign/Campaign01/wizard',
      klaviyoCampaignId: 'Campaign01'
    }
    const { rerender } = render(
      <CampaignScreen
        chat={null}
        initial={null}
        data={{ ...data, cards: [card] }}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: /The jar review/ }))
    expect(screen.getByText(/Scheduled in Klaviyo/)).toBeInTheDocument()
    expect(screen.getByText('A customer rewrote the label')).toBeInTheDocument()
    rerender(
      <CampaignScreen
        chat={null}
        initial={null}
        data={{
          ...data,
          cards: [{ ...card, id: 'klaviyo-sent-M1', state: 'sent' }]
        }}
      />
    )
    expect(screen.queryByText(/Scheduled in Klaviyo/)).toBeNull()
    expect(
      screen.getByRole('heading', { name: 'G | The jar review', hidden: true })
    ).toBeInTheDocument()
  })
  it('starts one email from the New chooser with GROS asking', () => {
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    fireEvent.click(screen.getByRole('button', { name: /^New$/ }))
    const choices = screen.getByRole('group', { name: 'New campaign options' })
    expect(
      within(choices).getByRole('button', { name: 'Plan a sequence' })
    ).toBeVisible()
    expect(
      within(choices).getByRole('link', { name: 'Follow a brand' })
    ).toHaveAttribute('href', '/plan/follow?month=2026-12')
    expect(
      within(choices).getByRole('button', { name: 'Plan my month' })
    ).toBeVisible()
    fireEvent.click(
      within(choices).getByRole('button', { name: 'Send an email' })
    )
    expect(screen.getByRole('dialog', { name: 'Send an email' })).toBeVisible()
    expect(mocks.conversation).not.toHaveBeenCalled()
  })
  it('asks about the email, shows designs, and only then opens Check', async () => {
    const id = '11111111-1111-4111-8111-111111111111'
    mocks.setupCall.mockResolvedValue({
      options: {
        timezone: 'UTC',
        products: [{ id: 'balm', title: 'Tallow Balm' }],
        offers: [{ code: 'WINTER10', percent: 10, expiresAt: '2027-01-31' }],
        audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }]
      }
    })
    mocks.topic.mockResolvedValue({
      items: [
        {
          id,
          subject: 'Sale inspiration',
          source: 'Fixture brand',
          channel: 'email_design',
          html: '<h1>Original</h1>',
          text: ''
        }
      ],
      error: null
    })
    const fetching = grosSays(balmSale)
    render(
      <CampaignScreen
        data={data}
        chat={chat}
        initial={{ mode: 'single', date: '2026-12-20' }}
      />
    )
    const dialog = screen.getByRole('dialog', { name: 'Send an email' })
    const step = () =>
      within(dialog)
        .getByRole('list', { name: 'Send an email progress' })
        .querySelector('[aria-current="step"]')
    const press = async (name: string) =>
      fireEvent.click(await within(dialog).findByRole('button', { name }))
    expect(step()).toHaveTextContent('Describe')
    expect(dialog).toHaveTextContent('What do you want to send?')
    // Any email: there is no list of kinds to choose from.
    expect(
      within(dialog).queryByRole('group', { name: 'What do you want to send?' })
    ).toBeNull()
    await tellGros(dialog, 'a winter sale, 10% off until sunday')
    // One question at a time, and nothing is chosen for him.
    const product = await within(dialog).findByRole('button', {
      name: 'Tallow Balm'
    })
    expect(product).toHaveAttribute('aria-pressed', 'false')
    expect(dialog).not.toHaveTextContent('Which code do they use?')
    expect(
      within(dialog).getByRole('button', { name: 'Use this product' })
    ).toBeDisabled()
    fireEvent.click(product)
    await press('Use this product')
    expect(
      within(dialog).getByRole('button', { name: '10% off · WINTER10' })
    ).toHaveAttribute('aria-pressed', 'false')
    await press('10% off · WINTER10')
    expect(dialog).toHaveTextContent('Which day should it start?')
    await press('Use this date')
    expect(step()).toHaveTextContent('Describe')
    await press('Engaged 90 days')
    fetching.mockRestore()
    expect(step()).toHaveTextContent('Pick a design')
    expect(mocks.topic).toHaveBeenCalledWith('winter sale, off')
    const use = within(dialog).getByRole('button', { name: 'Use this design' })
    expect(use).toBeDisabled()
    fireEvent.click(
      await within(dialog).findByRole('button', { name: 'Sale inspiration' })
    )
    expect(mocks.setup).not.toHaveBeenCalled()
    fireEvent.click(use)
    const check = mocks.setup.mock.lastCall![0]
    expect(check.seed).toMatchObject({
      mode: 'single',
      title: 'Winter sale',
      brief: '10% off until Sunday.',
      productIds: ['balm'],
      offerCode: 'WINTER10',
      audience: 'Engaged90',
      date: '2026-12-20',
      reference: id
    })
    expect(check.references).toContainEqual(expect.objectContaining({ id }))
    expect(
      mocks.setupCall.mock.calls.every(([{ op }]) => op === 'options')
    ).toBe(true)
    // Back to the designs after a save: the same campaign, with his changes.
    const row = { id: 'saved' }
    act(() => {
      check.guided.onInput({
        ...check.seed,
        date: '2027-01-05',
        offerCode: null,
        brief: 'Ends Sunday.'
      })
      check.guided.onSaved(row)
    })
    act(() => mocks.setup.mock.lastCall![0].guided.toDesigns())
    expect(step()).toHaveTextContent('Pick a design')
    expect(dialog).toHaveTextContent('Tuesday, January 5')
    expect(dialog).toHaveTextContent('Ends Sunday.')
    await press('Sale inspiration')
    await press('Use this design')
    const again = mocks.setup.mock.lastCall![0]
    expect(again.guided.row).toBe(row)
    expect(again.guided.request).toBe(check.guided.request)
    // Nothing can change under a running build.
    act(() => again.guided.onBuilding(true))
    expect(within(dialog).queryByRole('button', { name: /^Change/ })).toBeNull()
    expect(
      within(dialog).queryByRole('button', { name: 'Start over' })
    ).toBeNull()
    act(() => again.guided.onBuilding(false))
    // A later day than the code: GROS asks for the offer again.
    act(() => again.guided.onInput({ ...again.seed, offerCode: 'WINTER10' }))
    await press('Change: Which day should it start?')
    fireEvent.change(within(dialog).getByLabelText('Date'), {
      target: { value: '2027-02-10' }
    })
    await press('Use this date')
    expect(dialog).toHaveTextContent('WINTER10 can’t be used on that day.')
    await press('No discount')
    expect(step()).toHaveTextContent('Check')
    // Built: the next email starts empty.
    act(() => again.guided.onBuilt(true))
    act(() => again.onDone())
    fireEvent.click(screen.getByRole('button', { name: /^New$/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Send an email' }))
    expect(dialog).toHaveTextContent('What do you want to send?')
    expect(dialog).not.toHaveTextContent('Tallow Balm')
  })
  it('opens a new chat after he closed one, also while the last email is being set up (GROS-ASK-006)', async () => {
    mocks.setupCall.mockResolvedValue({
      options: {
        timezone: 'UTC',
        products: [{ id: 'balm', title: 'Tallow Balm' }],
        offers: [],
        audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }]
      }
    })
    const openDay = {
      text: 'An open day, lovely.',
      ui: {
        title: 'Open day',
        message: 'We open our doors on January 16.',
        format: 'text',
        ask: []
      }
    }
    const fetching = grosSays(openDay, openDay)
    render(
      <CampaignScreen
        data={data}
        chat={chat}
        initial={{ mode: 'single', date: '2026-12-20' }}
      />
    )
    const dialog = screen.getByRole('dialog', { name: 'Send an email' })
    const press = async (name: string) =>
      fireEvent.click(await within(dialog).findByRole('button', { name }))
    const reopen = async () => {
      await press('Close campaign planner')
      fireEvent.click(screen.getByRole('button', { name: /^New$/ }))
      fireEvent.click(screen.getByRole('button', { name: 'Send an email' }))
    }
    await tellGros(dialog, 'we open our doors')
    expect(await within(dialog).findByText('Who gets it?')).toBeVisible()
    // A click next to the window does not end the chat he is in.
    fireEvent.click(dialog, { clientX: -5 })
    expect(dialog).toHaveTextContent('we open our doors')
    await reopen()
    expect(dialog).toHaveTextContent('What do you want to send?')
    expect(dialog).not.toHaveTextContent('we open our doors')
    expect(
      within(dialog).queryByRole('button', { name: 'Start over' })
    ).toBeNull()

    const reopenAfterFailure = async () => {
      expect(dialog).toHaveTextContent('I could not finish this email.')
      await press('Engaged 90 days')
      const again = mocks.setup.mock.lastCall![0]
      expect(again.guided.request).toBe(first.guided.request)
      expect(again.seed.brief).toBe('We open our doors on January 16.')
    }
    await tellGros(dialog, 'we open our doors')
    await press('Engaged 90 days')
    fetching.mockRestore()
    const first = mocks.setup.mock.lastCall![0]
    act(() => first.guided.onBuilding(true))
    await reopen()
    expect(dialog).toHaveTextContent('Your last email is still being set up')
    // It fails with nobody watching: his email is there once, to try again.
    act(() => first.guided.onBuilding(false))
    await reopenAfterFailure()
    act(() => mocks.setup.mock.lastCall![0].guided.onBuilding(true))
    await reopen()
    expect(dialog).toHaveTextContent('Your last email is still being set up')
    act(() => first.guided.onBuilt(false))
    expect(dialog).toHaveTextContent('What do you want to send?')
    // What still comes in for the old email never lands in the new one.
    act(() => {
      first.guided.onSaved({ id: 'old' })
      first.guided.onInput({ ...first.seed, brief: 'Old words' })
      first.guided.onBuilding(false)
    })
    expect(dialog).toHaveTextContent('What do you want to send?')
    expect(dialog).not.toHaveTextContent('Old words')
  })
  it('asks one question at a time while GROS finds out what he wants (GROS-ASK-006)', async () => {
    mocks.setupCall.mockResolvedValue({
      options: { timezone: 'UTC', products: [], offers: [], audiences: [] }
    })
    const fetching = grosSays({
      text: 'I can’t make the code. Which do you want?'
    })
    render(
      <CampaignScreen
        data={data}
        chat={chat}
        initial={{ mode: 'single', date: '2026-12-20' }}
      />
    )
    const dialog = screen.getByRole('dialog', { name: 'Send an email' })
    await tellGros(dialog, 'something nice, can you make a code?')
    // The answer first: while GROS still reads, another button has this name.
    expect(
      await within(dialog).findByText('I can’t make the code.', {
        exact: false
      })
    ).toBeVisible()
    expect(
      within(dialog).getByRole('button', { name: 'Choose it myself' })
    ).toBeVisible()
    // GROS's own words are the question now.
    expect(dialog).not.toHaveTextContent('What do you want to send?')
    fetching.mockRestore()
  })
  it('lets him type to GROS, and asks only for what he did not say', async () => {
    mocks.setupCall.mockResolvedValue({
      options: {
        timezone: 'UTC',
        products: [{ id: 'balm', title: 'Tallow Balm' }],
        offers: [{ code: 'WINTER10', percent: 10 }],
        audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }]
      }
    })
    mocks.ask.mockResolvedValue({ chat: 'chat-1', turn: 'turn-1' })
    const fetching = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () =>
        Response.json({
          id: 'turn-1',
          chat: 'chat-1',
          status: 'succeeded',
          progress: '',
          canResume: false,
          body: JSON.stringify({
            format: 'gros-answer-v1',
            source: '',
            blocks: [{ type: 'text', text: 'A balm sale, good idea.' }],
            campaignUi: {
              type: 'email',
              title: 'Balm sale',
              products: ['Tallow Balm'],
              offer: null,
              message: 'Our balm is on sale.',
              format: 'design',
              ask: [{ about: 'offer', question: 'Which code?', options: [] }],
              audience: null,
              date: null,
              time: null
            }
          })
        })
      )
    try {
      render(
        <CampaignScreen
          data={data}
          chat={chat}
          initial={{ mode: 'single', date: '2026-12-20' }}
        />
      )
      const dialog = screen.getByRole('dialog', { name: 'Send an email' })
      const box = within(dialog).getByLabelText('Message to GROS')
      fireEvent.change(box, { target: { value: 'sale on the balm' } })
      await vi.waitFor(() =>
        expect(
          within(dialog).getByRole('button', { name: 'Send' })
        ).toBeEnabled()
      )
      fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }))
      expect(
        await within(dialog).findByText('A balm sale, good idea.')
      ).toBeVisible()
      expect(mocks.ask).toHaveBeenCalledWith(
        expect.objectContaining({
          question: 'sale on the balm',
          context: expect.stringContaining('Send an email chat.')
        })
      )
      expect(dialog).toHaveTextContent('Tallow Balm')
      expect(
        within(dialog).queryByRole('button', { name: 'Use this product' })
      ).toBeNull()
      expect(
        within(dialog).getByRole('button', { name: 'Change: Products' })
      ).toBeVisible()
      expect(dialog).toHaveTextContent('Which code?')
      // GROS can't answer: his words are back in the box.
      mocks.ask.mockResolvedValue({ error: 'Wait a minute.' })
      fireEvent.change(box, { target: { value: 'which one sells best?' } })
      fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }))
      expect(await within(dialog).findByText('Wait a minute.')).toBeVisible()
      expect(box).toHaveValue('which one sells best?')
    } finally {
      fetching.mockRestore()
    }
  })
  it('writes an apology: asks about a discount, never for a product, a day or a design', async () => {
    mocks.setupCall.mockResolvedValue({
      options: {
        timezone: 'UTC',
        products: [{ id: 'balm', title: 'Tallow Balm' }],
        offers: [{ code: 'WINTER10', percent: 10 }],
        audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }]
      }
    })
    mocks.ask.mockResolvedValue({ chat: 'chat-1', turn: 'turn-1' })
    const described: string[] = []
    let down = true
    const fetching = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url, init) => {
        if (String(url).endsWith('/campaign-segments')) {
          const { op, words } = JSON.parse(String(init?.body))
          if (op === 'describe') described.push(words)
          return Response.json(
            op === 'describe'
              ? {
                  proposal: {
                    segment: { name: 'Late orders', include: [], exclude: [] },
                    who: ['placed an order on or after December 20, 2026'],
                    not: []
                  }
                }
              : op === 'create' && down
                ? ((down = false), { error: 'Klaviyo did not answer.' })
                : op === 'create'
                  ? { made: { id: 'Late1', label: 'Late orders' } }
                  : { people: 214 }
          )
        }
        return Response.json({
          id: 'turn-1',
          chat: 'chat-1',
          status: 'succeeded',
          progress: '',
          canResume: false,
          body: JSON.stringify({
            format: 'gros-answer-v1',
            source: '',
            blocks: [
              {
                type: 'text',
                text: 'An apology for late orders, if that&#39;s right.'
              }
            ],
            campaignUi: {
              type: 'email',
              title: 'Sorry for late Christmas orders',
              products: [],
              offer: null,
              message: 'Your order can take until Friday, January 8.',
              audience: null,
              who: 'Bought between December 20 and 27, 2026',
              format: 'text',
              ask: [
                {
                  about: 'offer',
                  question: 'Give them a discount, to say sorry?',
                  options: []
                }
              ],
              date: null,
              time: null
            }
          })
        })
      })
    try {
      render(
        <CampaignScreen
          data={data}
          chat={chat}
          initial={{ mode: 'single', date: '2026-12-20' }}
        />
      )
      const dialog = screen.getByRole('dialog', { name: 'Send an email' })
      const press = async (name: string) =>
        fireEvent.click(await within(dialog).findByRole('button', { name }))
      fireEvent.change(within(dialog).getByLabelText('Message to GROS'), {
        target: { value: 'say sorry to christmas buyers' }
      })
      await vi.waitFor(() =>
        expect(
          within(dialog).getByRole('button', { name: 'Send' })
        ).toBeEnabled()
      )
      await press('Send')
      expect(
        await within(dialog).findByText(
          "An apology for late orders, if that's right."
        )
      ).toBeVisible()
      expect(dialog).toHaveTextContent('Sorry for late Christmas orders')
      expect(dialog).toHaveTextContent('until Friday, January 8.')
      // GROS asks the next thing while it makes the segment.
      expect(dialog).toHaveTextContent('Give them a discount, to say sorry?')
      await press('10% off · WINTER10')
      // SEG-DESCRIBE-002: GROS makes the group he asked for by itself. When
      // Klaviyo does not answer, one press tries again.
      expect(
        await within(dialog).findByText('Klaviyo did not answer.')
      ).toBeVisible()
      expect(dialog).toHaveTextContent(
        'No segment matches “Bought between December 20 and 27, 2026” yet.'
      )
      await press('Make this segment')
      expect(described).toEqual(['Bought between December 20 and 27, 2026'])
      await vi.waitFor(() =>
        expect(dialog).toHaveTextContent(
          'I made “Late orders” in Klaviyo: people who placed an order on or after December 20, 2026.'
        )
      )
      // What he said himself is a list, not questions he never got.
      expect(dialog).not.toHaveTextContent('What do you want to send?')
      expect(dialog).not.toHaveTextContent('When should it go out?')
      expect(dialog).not.toHaveTextContent('Pick a design')
      expect(dialog).not.toHaveTextContent('Which products')
      expect(dialog).not.toHaveTextContent('Which offer?')
      expect(mocks.setup.mock.lastCall![0].seed).toMatchObject({
        title: 'Sorry for late Christmas orders',
        brief: 'Your order can take until Friday, January 8.',
        audience: 'Late1',
        channel: 'email_text',
        productIds: [],
        offerCode: 'WINTER10',
        reference: null
      })
      // A look at the designs never forces a product on his message.
      act(() => mocks.setup.mock.lastCall![0].guided.toDesigns())
      expect(dialog).not.toHaveTextContent('Which products should it show?')
      expect(
        await within(dialog).findByText(/Late orders · 214 people/)
      ).toBeVisible()
      // Change shows the choices; it never makes the segment again.
      await press('Change: Goes to')
      expect(
        await within(dialog).findByRole('button', { name: 'Engaged 90 days' })
      ).toBeVisible()
      expect(
        within(dialog).queryByRole('button', { name: 'Make this segment' })
      ).toBeNull()
      expect(described).toHaveLength(1)
      await press('Late orders')
      await press('Send a text email, without a design')
      expect(mocks.setup.mock.lastCall![0].seed).toMatchObject({
        channel: 'email_text',
        productIds: [],
        messageOnly: true
      })
    } finally {
      fetching.mockRestore()
    }
  })
  it('talks about any email: its own questions, quick answers, and by hand when it cannot', async () => {
    mocks.setupCall.mockResolvedValue({
      options: {
        timezone: 'UTC',
        products: [{ id: 'balm', title: 'Tallow Balm' }],
        offers: [],
        audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }]
      }
    })
    const openDay = 'We open our studio on Saturday, January 16.'
    const fetching = grosSays(
      {
        text: 'An open day, lovely.',
        ui: {
          title: 'Open day',
          message: openDay,
          format: 'text',
          audience: 'Engaged 90 days',
          ask: [
            { about: 'detail', question: 'Where is it?', options: [] },
            {
              about: 'detail',
              question: 'Do people need to sign up?',
              options: ['No, just come']
            }
          ]
        }
      },
      {
        text: 'Good, I added the address.',
        ui: {
          message: `${openDay} It is at 5 Mill Street.`,
          ask: [
            {
              about: 'detail',
              question: 'Do people need to sign up?',
              options: ['No, just come']
            }
          ]
        }
      },
      {
        text: 'Then I say they can just walk in.',
        ui: { ask: [] }
      },
      { text: 'Tell me a bit more.' }
    )
    try {
      render(
        <CampaignScreen
          data={data}
          chat={chat}
          initial={{ mode: 'single', date: '2026-12-20' }}
        />
      )
      const dialog = screen.getByRole('dialog', { name: 'Send an email' })
      const press = async (name: string) =>
        fireEvent.click(await within(dialog).findByRole('button', { name }))
      await tellGros(dialog, 'we open our studio on jan 16')
      expect(await within(dialog).findByText('Where is it?')).toBeVisible()
      await tellGros(dialog, '5 Mill Street')
      // His answer reads on under the question, like any talk.
      expect(
        await within(dialog).findByText('Good, I added the address.')
      ).toBeVisible()
      expect(within(dialog).getByText('Where is it?')).toBeVisible()
      expect(within(dialog).getByText('5 Mill Street')).toBeVisible()
      expect(mocks.ask).toHaveBeenLastCalledWith(
        expect.objectContaining({
          context: expect.stringContaining(
            'The app is now asking: Where is it?'
          )
        })
      )
      await press('No, just come')
      expect(
        await within(dialog).findByText('Then I say they can just walk in.')
      ).toBeVisible()
      // Nothing changed and nothing is open: on to the email, never stuck.
      expect(mocks.setup.mock.lastCall![0].seed).toMatchObject({
        title: 'Open day',
        brief: `${openDay} It is at 5 Mill Street.`,
        channel: 'email_text',
        messageOnly: true,
        productIds: []
      })
      await press('Start over')
      await tellGros(dialog, 'our prices go up in march')
      expect(
        await within(dialog).findByText('Tell me a bit more.')
      ).toBeVisible()
      // GROS made nothing of it: he is never stuck.
      await press('Choose it myself')
      expect(dialog).toHaveTextContent('our prices go up in march')
      await press('Send a text email, without products')
      await press('No discount')
      await press('Engaged 90 days')
      await press('Use this date')
      expect(mocks.setup.mock.lastCall![0].seed).toMatchObject({
        brief: 'our prices go up in march',
        channel: 'email_text',
        messageOnly: true
      })
    } finally {
      fetching.mockRestore()
    }
  })
  it('makes his segment once while he types on, and asks again when it is empty', async () => {
    mocks.setupCall.mockResolvedValue({
      options: {
        timezone: 'UTC',
        products: [],
        offers: [],
        audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }]
      }
    })
    let turn = 0
    mocks.ask.mockImplementation(async () => ({
      chat: 'chat-1',
      turn: `turn-${++turn}`
    }))
    const nothing = {
      type: 'email',
      title: null,
      products: [],
      offer: null,
      message: null,
      audience: null,
      who: null,
      date: null,
      time: null
    }
    const calls: string[] = []
    let made = () => {}
    const waiting = new Promise<void>((resolve) => (made = resolve))
    const fetching = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url, init) => {
        if (String(url).endsWith('/campaign-segments')) {
          const { op } = JSON.parse(String(init?.body))
          calls.push(op)
          if (op === 'create') await waiting
          return Response.json(
            op === 'describe'
              ? {
                  proposal: {
                    segment: { name: 'Late orders', include: [], exclude: [] },
                    who: ['placed an order on or after December 20, 2026'],
                    not: []
                  }
                }
              : op === 'create'
                ? { made: { id: 'Late1', label: 'Late orders' } }
                : { people: 0 }
          )
        }
        const first = String(url).endsWith('turn-1')
        return Response.json({
          id: 'turn',
          chat: 'chat-1',
          status: 'succeeded',
          progress: '',
          canResume: false,
          body: JSON.stringify({
            format: 'gros-answer-v1',
            source: '',
            blocks: [{ type: 'text', text: first ? 'Got it.' : 'At nine.' }],
            campaignUi: first
              ? {
                  ...nothing,
                  message: 'Your order is late.',
                  format: 'text',
                  who: 'Ordered on or after December 20, 2026'
                }
              : { ...nothing, time: '09:00' }
          })
        })
      })
    try {
      render(
        <CampaignScreen
          data={data}
          chat={chat}
          initial={{ mode: 'single', date: '2026-12-20' }}
        />
      )
      const dialog = screen.getByRole('dialog', { name: 'Send an email' })
      const say = async (value: string) => {
        fireEvent.change(within(dialog).getByLabelText('Message to GROS'), {
          target: { value }
        })
        await vi.waitFor(() =>
          expect(
            within(dialog).getByRole('button', { name: 'Send' })
          ).toBeEnabled()
        )
        fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }))
      }
      await say('sorry to those who bought from the 20th')
      expect(
        await within(dialog).findByRole('button', { name: 'Make this segment' })
      ).toHaveAttribute('aria-busy', 'true')
      await vi.waitFor(() => expect(calls).toContain('create'))
      await say('send it at nine')
      expect(await within(dialog).findByText('At nine.')).toBeVisible()
      made()
      expect(
        await within(dialog).findByText(/I made “Late orders” in Klaviyo/)
      ).toBeVisible()
      expect(
        await within(dialog).findByText(/Nobody matches “Late orders”/)
      ).toBeVisible()
      expect(
        within(dialog).getByRole('button', { name: 'Engaged 90 days' })
      ).toBeVisible()
      expect(calls).toEqual(['describe', 'create', 'people'])
    } finally {
      fetching.mockRestore()
    }
  })
  it('starts a new email for an audience link, and leaves an audience idea to the chat', async () => {
    mocks.setupCall.mockResolvedValue({
      options: {
        timezone: 'UTC',
        products: [],
        offers: [],
        audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }]
      }
    })
    const audience = {
      key: 'segment:Engaged90',
      name: 'Engaged 90 days',
      rule: null,
      people: 10,
      segmentId: 'Engaged90',
      sample: false
    }
    const view = render(
      <CampaignScreen
        data={data}
        chat={chat}
        initial={{ mode: 'single', date: '2026-12-20' }}
      />
    )
    const fetching = grosSays(balmSale, balmSale)
    const dialog = screen.getByRole('dialog', { name: 'Send an email' })
    await tellGros(dialog, 'a winter sale')
    expect(await screen.findByText('What goes on sale?')).toBeVisible()
    view.rerender(
      <CampaignScreen
        data={data}
        chat={chat}
        initial={{ mode: 'single', date: '2026-12-21', audience }}
      />
    )
    expect(dialog).toHaveTextContent('What do you want to send?')
    await tellGros(dialog, 'a winter sale')
    expect(await screen.findByText('What goes on sale?')).toBeVisible()
    fetching.mockRestore()
    expect(mocks.conversation).not.toHaveBeenCalled()
    view.rerender(
      <CampaignScreen
        data={data}
        chat={chat}
        initial={{
          mode: 'single',
          date: '2026-12-21',
          audience: { ...audience, key: 'idea:x', segmentId: null }
        }}
      />
    )
    expect(mocks.conversation).toHaveBeenCalled()
  })
  it('shows Klaviyo, designed and unscheduled work in the artboard list and opens actual previews', () => {
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'List' }))
    const list = screen.getByRole('region', { name: 'Campaign list' })
    expect(within(list).getByText('In Klaviyo')).toBeVisible()
    expect(within(list).getByText('Designed')).toBeVisible()
    expect(within(list).getByText('Unscheduled')).toBeVisible()
    fireEvent.click(
      within(list).getByRole('button', { name: /Collection launch/ })
    )
    expect(screen.getByTitle('Collection launch design')).toHaveAttribute(
      'sandbox',
      ''
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Close campaign preview' })
    )
    fireEvent.click(within(list).getByRole('button', { name: /Founder note/ }))
    expect(screen.getByText('The full saved founder letter.')).toBeVisible()
    fireEvent.click(
      screen.getByRole('button', { name: 'Close campaign preview' })
    )
    fireEvent.click(
      within(list).getByRole('button', { name: /Launch reminder/ })
    )
    expect(screen.getByText('Your early access starts now.')).toBeVisible()
  })
  it.each([
    ['Product drop', 'product-drop', 'What’s launching?', '2026-12-15'],
    ['Restock', 'restock', 'What’s back?', '2026-12-13'],
    ['Sale', 'sale-event', 'What’s on sale?', '2026-12-11']
  ])(
    'walks the %s sequence through the five artboard steps and retains setup choices',
    async (name, id, asks, firstDate) => {
      render(<CampaignScreen data={data} chat={chat} initial={null} />)
      const section = screen.getByRole('region', { name: 'Launch a sequence' })
      fireEvent.click(within(section).getByRole('button', { name }))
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
        within(steps).getByRole('button', { name: 'Pick' })
      ).toHaveAttribute('aria-current', 'step')
      fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
      fireEvent.click(within(dialog).getByRole('radio', { name: /Aggressive/ }))
      fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
      expect(
        within(dialog).getByRole('heading', { name: 'Info needed' })
      ).toBeVisible()
      // CAMP-SEQ-CHAT-001: GROS asks one thing at a time, only what it needs.
      const next = within(dialog).getByRole('button', { name: 'Next' })
      const press = async (label: string) =>
        fireEvent.click(
          await within(dialog).findByRole('button', { name: label })
        )
      const sale = id === 'sale-event'
      expect(within(dialog).getByText(asks)).toBeVisible()
      expect(within(dialog).queryByText('Who gets it?')).toBeNull()
      expect(next).toBeDisabled()
      await press('Tallow Balm')
      await press('Use this product')
      expect(within(dialog).queryByText('Is there a code?') !== null).toBe(sale)
      if (sale) await press('10% off · WINTER10')
      await press('Nothing special')
      await press('Engaged 90 days')
      expect(within(dialog).getByLabelText('Date')).toHaveValue(firstDate)
      fireEvent.change(within(dialog).getByLabelText('Time · UTC'), {
        target: { value: '13:00' }
      })
      expect(next).toBeDisabled()
      await press('Use this date')
      expect(within(dialog).getByText(/I have everything I need/)).toBeVisible()
      expect(
        within(dialog).getByRole('complementary', { name: 'Your sequence' })
      ).toHaveTextContent(/Tallow Balm.*Engaged 90 days.*13:00/)
      fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
      expect(
        within(dialog).getByRole('button', { name: 'GROS picks for me' })
      ).toHaveAttribute('aria-pressed', 'true')
      fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
      expect(
        within(dialog).getByRole('heading', { name: 'Set up the launch' })
      ).toBeVisible()
      expect(
        within(dialog).getByRole('list', { name: 'Sequence calendar' })
      ).toBeVisible()
      fireEvent.click(within(dialog).getByRole('button', { name: 'Set it up' }))
      expect(mocks.setup).toHaveBeenLastCalledWith(
        expect.objectContaining({
          seed: expect.objectContaining({
            playbook: id,
            intensity: 'aggressive',
            time: '13:00',
            date: firstDate,
            productIds: ['balm'],
            offerCode: sale ? 'WINTER10' : null,
            audience: 'Engaged90',
            brief: expect.stringContaining('Tallow Balm')
          })
        })
      )
    }
  )
  const toInfo = (name = 'Restock') => {
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    fireEvent.click(
      within(
        screen.getByRole('region', { name: 'Launch a sequence' })
      ).getByRole('button', { name })
    )
    const dialog = screen.getByRole('dialog', {
      name: 'Launch a campaign sequence'
    })
    for (let i = 0; i < 2; i++)
      fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
    return within(dialog)
  }
  /** A sequence that is not among the first cards. */
  const toInfoOf = (name: string) => {
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    const shelf = screen.getByRole('region', { name: 'Launch a sequence' })
    fireEvent.change(within(shelf).getByRole('searchbox'), {
      target: { value: name }
    })
    fireEvent.click(within(shelf).getByRole('button', { name }))
    const dialog = within(
      screen.getByRole('dialog', { name: 'Launch a campaign sequence' })
    )
    for (let i = 0; i < 2; i++)
      fireEvent.click(dialog.getByRole('button', { name: 'Next' }))
    return dialog
  }
  it('says in the chat that a day is too soon, and changes it or removes messages', async () => {
    const info = toInfo('Product drop')
    const press = async (label: string) =>
      fireEvent.click(await info.findByRole('button', { name: label }))
    const soonDay = addDays(data.today, 1)
    const useSoon = async () => {
      fireEvent.change(await info.findByLabelText('Date'), {
        target: { value: soonDay }
      })
      await press('Use this date')
    }
    await press('Tallow Balm')
    await press('Use this product')
    await press('Nothing special')
    await press('Engaged 90 days')
    expect(info.queryByText(/is too soon/)).toBeNull()
    await useSoon()
    const chat = info.getByRole('region', { name: 'Chat with GROS' })
    expect(within(chat).getByText(/is too soon for/)).toBeVisible()
    expect(info.queryByText(/I have everything I need/)).toBeNull()
    // Said once, in the chat, and he decides before going on.
    expect(info.queryByText(/would land before today/)).toBeNull()
    expect(info.getByRole('button', { name: 'Next' })).toBeDisabled()
    fireEvent.click(info.getByRole('button', { name: /^Remove these / }))
    expect(info.getByText(/I removed them/)).toBeVisible()
    expect(info.getByText(/I have everything I need/)).toBeVisible()
    expect(info.getByRole('button', { name: 'Next' })).toBeEnabled()
    // Start over forgets that he removed them.
    fireEvent.click(info.getByRole('button', { name: 'Start over' }))
    await press('Tallow Balm')
    await press('Use this product')
    await press('Nothing special')
    await press('Engaged 90 days')
    await useSoon()
    fireEvent.click(info.getByRole('button', { name: /^Change to / }))
    expect(info.getByText(/Every message can go out/)).toBeVisible()
    // What GROS asked stays in the chat, with his new day as the answer.
    expect(info.getByText(/is too soon/)).toBeVisible()
    expect(info.queryByRole('button', { name: /^Remove these / })).toBeNull()
    expect(info.getByRole('button', { name: 'Next' })).toBeEnabled()
    // The same early day again is asked again, and he can type his answer.
    fireEvent.click(info.getByRole('button', { name: /^Change: .*too soon/ }))
    await useSoon()
    expect(info.queryByText(/\d+ removed/)).toBeNull()
    fireEvent.change(info.getByLabelText('Message to GROS'), {
      target: { value: 'remove them' }
    })
    fireEvent.click(info.getByRole('button', { name: 'Send' }))
    expect(info.getByText(/I removed them/)).toBeVisible()
    expect(info.getByText(/\d+ removed/)).toBeVisible()
  })
  it('picks up to three real products in Info, best sellers first', async () => {
    mocks.setupCall.mockResolvedValue({
      options: {
        timezone: 'UTC',
        products: [
          ...Array.from({ length: 9 }, (_, i) => ({
            id: `p${i}`,
            title: `Soap ${i}`,
            unitsSold90d: 50 - i
          })),
          { id: 'rare', title: 'Rare oil' },
          { id: 'new', title: 'New serum', pushedFirst: true },
          { id: 'ship', title: 'Shipping protection', unitsSold90d: 900 }
        ],
        audiences: [],
        offers: []
      }
    })
    const info = toInfo()
    const lead = await info.findByRole('button', { name: 'New serum' })
    // Nothing is chosen for him.
    expect(lead).toHaveAttribute('aria-pressed', 'false')
    expect(
      info.getByRole('button', { name: 'Use this product' })
    ).toBeDisabled()
    expect(info.queryByText('Shipping protection')).toBeNull()
    expect(info.queryByRole('button', { name: 'Rare oil' })).toBeNull()
    const search = info.getByRole('searchbox', { name: 'Search products' })
    fireEvent.change(search, { target: { value: 'rare' } })
    fireEvent.click(info.getByRole('button', { name: 'Rare oil' }))
    fireEvent.change(search, { target: { value: '' } })
    // A pick from further down stays in view.
    expect(info.getByRole('button', { name: 'Rare oil' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    fireEvent.click(info.getByRole('button', { name: 'Soap 1' }))
    fireEvent.click(info.getByRole('button', { name: 'Soap 2' }))
    expect(info.getByRole('button', { name: 'Soap 3' })).toBeDisabled()
    fireEvent.click(info.getByRole('button', { name: 'Use these products' }))
    // In the chat and in the panel beside it.
    expect(info.getAllByText('Soap 1, Soap 2, Rare oil')).toHaveLength(2)
  })
  it('never carries a code, words or a day over to another sequence', async () => {
    const info = toInfo('Sale')
    const press = async (name: string) =>
      fireEvent.click(await info.findByRole('button', { name }))
    await press('Tallow Balm')
    await press('Use this product')
    await press('10% off · WINTER10')
    await press('Nothing special')
    await press('Engaged 90 days')
    await press('Use this date')
    await press('Pick')
    await press('Restock')
    await press('Next')
    await press('Next')
    // The product stays ticked, but the question is another one.
    expect(info.getByText('What’s back?')).toBeVisible()
    expect(
      await info.findByRole('button', { name: 'Tallow Balm' })
    ).toHaveAttribute('aria-pressed', 'true')
    const panel = info.getByRole('complementary', { name: 'Your sequence' })
    expect(panel).not.toHaveTextContent('WINTER10')
    expect(panel).toHaveTextContent('Engaged 90 days')
    await press('Use this product')
    await press('Nothing special')
    expect(info.getByText('When is restock day?')).toBeVisible()
    await press('Use this date')
    await press('Next')
    await press('Next')
    await press('Set it up')
    expect(mocks.setup).toHaveBeenLastCalledWith(
      expect.objectContaining({
        seed: expect.objectContaining({ playbook: 'restock', offerCode: null })
      })
    )
  })
  it('says when the store could not be read, and reads it again', async () => {
    mocks.setupCall.mockRejectedValueOnce(new Error('Not read just now.'))
    const info = toInfo()
    expect(await info.findByRole('alert')).toHaveTextContent(
      'Not read just now.'
    )
    expect(info.getByRole('button', { name: 'Next' })).toBeDisabled()
    fireEvent.click(info.getByRole('button', { name: 'Try again' }))
    expect(
      await info.findByRole('button', { name: 'Tallow Balm' })
    ).toBeVisible()
  })
  it('reads what he types about a sequence and asks only the rest', async () => {
    mocks.ask.mockResolvedValue({ chat: 'chat-1', turn: 'turn-1' })
    const fetching = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () =>
        Response.json({
          id: 'turn-1',
          chat: 'chat-1',
          status: 'succeeded',
          progress: '',
          canResume: false,
          body: JSON.stringify({
            format: 'gros-answer-v1',
            source: '',
            blocks: [{ type: 'text', text: 'The balm is back on January 10.' }],
            campaignUi: {
              type: 'email',
              // A sequence keeps its kind, whatever the model says.
              topic: 'sale',
              title: 'Another name',
              products: ['Tallow Balm'],
              offer: null,
              message: 'It sold out in two days last time.',
              audience: null,
              date: '2027-01-10',
              time: null
            }
          })
        })
      )
    try {
      const info = toInfo()
      await info.findByRole('button', { name: 'Tallow Balm' })
      fireEvent.change(info.getByLabelText('Message to GROS'), {
        target: { value: 'the balm is back on January 10' }
      })
      fireEvent.click(info.getByRole('button', { name: 'Send' }))
      expect(
        await info.findByText('The balm is back on January 10.')
      ).toBeVisible()
      expect(mocks.ask).toHaveBeenLastCalledWith(
        expect.objectContaining({
          context: expect.stringMatching(
            /^Send an email chat\.[^]*Launch a sequence: Restock, 5 messages[^]*Restock day/
          )
        })
      )
      // Only the audience is still open.
      expect(info.getByText('Who gets it?')).toBeVisible()
      expect(info.getByRole('button', { name: 'Next' })).toBeDisabled()
      fireEvent.click(info.getByRole('button', { name: 'Engaged 90 days' }))
      expect(info.getByText(/I have everything I need/)).toBeVisible()
      expect(info.getByRole('button', { name: 'Next' })).toBeEnabled()
      expect(
        info.getByRole('complementary', { name: 'Your sequence' })
      ).toHaveTextContent(/It sold out in two days last time\..*Jan 10/)
    } finally {
      fetching.mockRestore()
    }
  })
  it('knows the day of a holiday and lets him change it', async () => {
    const info = toInfoOf('New year')
    const panel = info.getByRole('complementary', { name: 'Your sequence' })
    expect(panel).toHaveTextContent('New Year’s DayFri, Jan 1')
    const press = async (name: string) =>
      fireEvent.click(await info.findByRole('button', { name }))
    await press('Tallow Balm')
    await press('Use this product')
    await press('No code')
    await press('Nothing special')
    await press('Engaged 90 days')
    // Never asked for the date.
    expect(info.getByText(/I have everything I need/)).toBeVisible()
    await press('Change: New Year’s Day')
    expect(info.getByLabelText('Date')).toHaveValue('2027-01-01')
  })
  it('adds his own code in the chat and chooses it', async () => {
    const info = toInfo('Sale')
    const press = async (name: string) =>
      fireEvent.click(await info.findByRole('button', { name }))
    await press('Tallow Balm')
    await press('Use this product')
    await press('Add a code')
    const fill = (label: string, value: string) =>
      fireEvent.change(info.getByLabelText(label), { target: { value } })
    const store = await mocks.setupCall.mock.results[0]!.value
    mocks.setupCall.mockResolvedValue({
      options: {
        ...store.options,
        maxDiscountPercent: 20,
        offers: [
          ...store.options.offers,
          { id: 'n', code: 'NY20', percent: 20, expiresAt: null }
        ]
      }
    })
    mocks.addCode.mockResolvedValueOnce({
      error: 'NY20 is already in your list.'
    })
    fill('Code', 'NY20')
    fill('Percent off', '20')
    await press('Use this code')
    expect(await info.findByRole('alert')).toHaveTextContent(
      'already in your list'
    )
    mocks.addCode.mockResolvedValueOnce({ message: 'Added NY20.' })
    await press('Use this code')
    expect(
      await info.findByText('Anything customers must know? (optional)')
    ).toBeVisible()
    expect(info.getByText('20% off · NY20')).toBeVisible()
    expect(Object.fromEntries(mocks.addCode.mock.lastCall![1])).toEqual({
      code: 'NY20',
      percent: '20',
      expires: ''
    })
  })
  it('makes a new code in his store by his press, and chooses it', async () => {
    const before = await mocks.setupCall({ op: 'options' })
    const options = {
      ...before.options,
      maxDiscountPercent: 20,
      storeCodes: 'make'
    }
    mocks.setupCall.mockResolvedValue({ options })
    mocks.addCode.mockClear()
    const info = toInfo('Sale')
    const press = async (name: string) =>
      fireEvent.click(await info.findByRole('button', { name }))
    await press('Tallow Balm')
    await press('Use this product')
    await press('Make a new code')
    expect(
      info.getByText('Works on your whole store, once per customer')
    ).toBeVisible()
    const fill = (label: string, value: string) =>
      fireEvent.change(info.getByLabelText(label), { target: { value } })
    fill('Code', 'NEWYEAR30')
    fill('Percent off', '30')
    await press('Make this code')
    expect(await info.findByRole('alert')).toHaveTextContent(
      'The most you allow is 20% off.'
    )
    expect(mocks.makeCode).not.toHaveBeenCalled()
    // A code he has gives another percent than the card says.
    fill('Code', options.offers[0].code)
    fill('Percent off', '7')
    await press('Make this code')
    expect(await info.findByRole('alert')).toHaveTextContent(
      'Choose another name.'
    )
    expect(mocks.makeCode).not.toHaveBeenCalled()
    fill('Code', 'NEWYEAR20')
    fill('Percent off', '20')
    mocks.makeCode.mockResolvedValueOnce({ message: 'NEWYEAR20 works.' })
    mocks.setupCall.mockResolvedValue({
      options: {
        ...options,
        offers: [
          ...options.offers,
          { id: 'n', code: 'NEWYEAR20', percent: 20, expiresAt: null }
        ]
      }
    })
    await press('Make this code')
    expect(
      await info.findByText('Anything customers must know? (optional)')
    ).toBeVisible()
    expect(info.getByText('20% off · NEWYEAR20')).toBeVisible()
    expect(mocks.makeCode).toHaveBeenCalledTimes(1)
    expect(mocks.addCode).not.toHaveBeenCalled()
  })
  it('never saves a code above his biggest discount', async () => {
    const before = await mocks.setupCall({ op: 'options' })
    mocks.setupCall.mockResolvedValue({
      options: { ...before.options, maxDiscountPercent: 20 }
    })
    mocks.addCode.mockClear()
    const info = toInfo('Sale')
    const press = async (name: string) =>
      fireEvent.click(await info.findByRole('button', { name }))
    await press('Tallow Balm')
    await press('Use this product')
    await press('Add a code')
    fireEvent.change(info.getByLabelText('Code'), { target: { value: 'BIG' } })
    fireEvent.change(info.getByLabelText('Percent off'), {
      target: { value: '50' }
    })
    await press('Use this code')
    expect(await info.findByRole('alert')).toHaveTextContent(
      'The most you allow is 20% off.'
    )
    expect(mocks.addCode).not.toHaveBeenCalled()
  })
  it('changes the finished plan in the chat, and hands on niche designs', async () => {
    mocks.designs.mockResolvedValue({
      found: [
        {
          id: 'niche',
          subject: 'Back at last',
          source: 'Another soap brand',
          channel: 'email_design',
          html: '<p>niche</p>',
          text: ''
        }
      ],
      pack: {
        name: 'Heaven',
        emails: [
          {
            id: 'pack',
            title: 'Pack email',
            thumb: null,
            htmlPreview: null,
            about: 'restock',
            quality: 90
          }
        ]
      }
    })
    const info = toInfo()
    const press = async (name: string | RegExp) =>
      fireEvent.click(await info.findByRole('button', { name }))
    await press('Tallow Balm')
    await press('Use this product')
    await press('Nothing special')
    await press('Engaged 90 days')
    await press('Use this date')
    await press('Next')
    expect(
      await info.findByText('Or from your design pack, when none fits')
    ).toBeVisible()
    await press('I’ll pick')
    expect(info.getByText('GROS pick · Back at last')).toBeVisible()
    expect(info.getByText('Another soap brand')).toBeVisible()
    expect(info.queryByText(/Build from your brand/)).toBeNull()
    const panel = info.getByRole('complementary', { name: 'Your sequence' })
    const before = within(panel).getAllByRole('listitem').length
    await press('Change the plan')
    expect(info.getByText(/What do you want to change/)).toBeVisible()
    await press('Remove a message')
    const [first] = info.getAllByRole('button', { name: /^Remove “/ })
    const title = /“(.+)”/.exec(first!.textContent!)![1]!
    fireEvent.click(first!)
    expect(
      info.getByText(new RegExp(`Done, I removed “${title}”`))
    ).toBeVisible()
    expect(panel).toHaveTextContent('1 removed')
    expect(within(panel).getAllByRole('listitem')).toHaveLength(before)
    // Back in with his own words, then out again.
    const say = (value: string) => {
      fireEvent.change(info.getByLabelText('Message to GROS'), {
        target: { value }
      })
      fireEvent.click(info.getByRole('button', { name: 'Send' }))
    }
    say(`put ${title} back`)
    expect(panel).not.toHaveTextContent('1 removed')
    say(`remove the ${title} message`)
    expect(panel).toHaveTextContent('1 removed')
    await press('Done')
    await press('Next')
    await press('Set it up')
    const seen = mocks.setup.mock.lastCall![0]
    expect(seen.seed.skipped).toHaveLength(1)
    expect(Object.values(seen.seed.references)).toContain('niche')
    expect(seen.references).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'niche', subject: 'Back at last' })
      ])
    )
  })
  it('takes messages out when GROS understood which ones', async () => {
    mocks.ask.mockResolvedValue({ chat: 'chat-1', turn: 'turn-1' })
    const fetching = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () =>
        Response.json({
          id: 'turn-1',
          chat: 'chat-1',
          status: 'succeeded',
          progress: '',
          canResume: false,
          body: JSON.stringify({
            format: 'gros-answer-v1',
            source: '',
            blocks: [{ type: 'text', text: 'A calmer launch.' }],
            campaignUi: {
              type: 'email',
              products: [],
              offer: null,
              message: null,
              audience: null,
              date: null,
              time: null,
              messages: { remove: ['Final reminder'], back: [] }
            }
          })
        })
      )
    try {
      const info = toInfo('Sale')
      await info.findByRole('button', { name: 'Tallow Balm' })
      fireEvent.change(info.getByLabelText('Message to GROS'), {
        target: { value: 'I do not want the final push' }
      })
      fireEvent.click(info.getByRole('button', { name: 'Send' }))
      expect(await info.findByText('A calmer launch.')).toBeVisible()
      expect(mocks.ask.mock.lastCall![0].context).toContain('“Final reminder”')
      expect(info.getByText(/Done, I removed “Final reminder”/)).toBeVisible()
    } finally {
      fetching.mockRestore()
    }
  })
  it('opens an arriving campaign link when the workspace is already mounted', () => {
    const { rerender } = render(
      <CampaignScreen data={data} chat={chat} initial={null} />
    )
    rerender(
      <CampaignScreen
        data={data}
        chat={chat}
        initial={{ mode: 'sequence', date: '2026-12-15', purpose: 'restock' }}
      />
    )
    expect(
      screen.getByRole('dialog', { name: 'Launch a campaign sequence' })
    ).toBeVisible()
    rerender(<CampaignScreen data={data} chat={chat} initial={null} />)
    expect(
      screen.queryByRole('dialog', { name: 'Launch a campaign sequence' })
    ).toBeNull()
  })

  it.each([
    ['2026-12', '2026-12'],
    ['2027-02', '2027-02'],
    ['2026-11', '2026-12']
  ])('opens from %s on %s instead of advancing a month', (viewed, selected) => {
    render(
      <CampaignScreen
        data={{ ...data, month: viewed }}
        chat={chat}
        initial={null}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Plan my month' }))
    expect(screen.getByLabelText('Month to plan')).toHaveValue(selected)
  })

  it('keeps setup choices while changing months and sends the selected month and count', async () => {
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Plan my month' }))
    let dialog = screen.getByRole('dialog', { name: 'Plan December 2026' })
    fireEvent.change(within(dialog).getByLabelText('Anything else'), {
      target: { value: 'Focus on gifts' }
    })
    fireEvent.click(
      within(dialog).getByRole('button', { name: '5', exact: true })
    )
    fireEvent.change(within(dialog).getByLabelText('Month to plan'), {
      target: { value: '2027-02' }
    })
    dialog = screen.getByRole('dialog', { name: 'Plan February 2027' })
    expect(within(dialog).getByLabelText('Anything else')).toHaveValue(
      'Focus on gifts'
    )
    expect(within(dialog).getByText('20 emails in February')).toBeVisible()
    expect(within(dialog).queryByText('Christmas Day')).toBeNull()
    const mixTotal = ['Sales', 'Education', 'Brand story'].reduce(
      (sum, label) =>
        sum +
        Number(within(dialog).getByLabelText(label + ' emails').textContent),
      0
    )
    expect(mixTotal).toBe(20)
    fireEvent.click(
      within(dialog).getByRole('button', { name: '4', exact: true })
    )
    expect(within(dialog).getByText('16 emails in February')).toBeVisible()
    fireEvent.click(
      within(dialog).getByRole('button', { name: '5', exact: true })
    )
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Plan my month' })
    )
    expect(mocks.reply).toHaveBeenCalledWith(
      expect.stringContaining('Plan February: 20 emails'),
      expect.stringMatching(
        /2027-02-01 to 2027-02-28[^]*Plan 20 emails, about 5 a week[^]*Focus on gifts/
      )
    )
    expect(mocks.conversation.mock.lastCall![0].embedded.context).toContain(
      '2027-02'
    )
    expect(mocks.replace.mock.lastCall![0]).toContain('date=2027-02-01')
  })

  it('reads the selected month’s new holidays without resetting setup', () => {
    const { rerender } = render(
      <CampaignScreen data={data} chat={chat} initial={null} />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Plan my month' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Anything else'), {
      target: { value: 'Keep this note' }
    })
    fireEvent.change(within(dialog).getByLabelText('Month to plan'), {
      target: { value: '2027-01' }
    })
    expect(mocks.replace.mock.lastCall![0]).toContain(
      'month=2027-01&mode=month'
    )
    rerender(
      <CampaignScreen
        data={{
          ...data,
          month: '2027-01',
          holidays: {
            ...data.holidays!,
            dates: [
              {
                ...data.holidays!.dates[0]!,
                date: '2027-01-14',
                name: 'Winter launch'
              }
            ]
          }
        }}
        chat={chat}
        initial={{ mode: 'month', date: '2027-01-01' }}
      />
    )
    expect(within(dialog).getByLabelText('Anything else')).toHaveValue(
      'Keep this note'
    )
    expect(
      within(dialog).getByRole('checkbox', { name: 'Winter launch' })
    ).toBeChecked()
    expect(within(dialog).queryByText('Christmas Day')).toBeNull()
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Plan my month' })
    )
    expect(mocks.reply).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining('2027-01-14 Winter launch')
    )
  })

  it('plans the remaining future days without losing setup choices', () => {
    render(
      <CampaignScreen
        data={{ ...data, month: '2027-02' }}
        chat={chat}
        initial={null}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Plan my month' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Anything else'), {
      target: { value: 'Use winter stock' }
    })
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Plan remaining days' })
    )
    expect(within(dialog).getByLabelText('Month to plan')).toHaveValue(
      '2026-12'
    )
    expect(within(dialog).getByLabelText('Anything else')).toHaveValue(
      'Use winter stock'
    )
    expect(
      within(dialog).getByRole('button', { name: 'Tue, Dec 8', exact: true })
    ).toBeDisabled()
    expect(
      within(dialog).getByRole('button', { name: 'Wed, Dec 9', exact: true })
    ).toBeEnabled()
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Plan my month' })
    )
    expect(mocks.reply).toHaveBeenCalledWith(
      expect.stringContaining('Plan December: 10 emails'),
      expect.stringContaining('Planning dates: 2026-12-09 to 2026-12-31')
    )
  })

  it('prevents an empty or past planning month', () => {
    render(
      <CampaignScreen
        data={{ ...data, today: '2026-12-31' }}
        chat={chat}
        initial={null}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Plan my month' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/No remaining days/)).toBeVisible()
    expect(
      within(dialog).getByRole('button', { name: 'Plan my month' })
    ).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText('Month to plan'), {
      target: { value: '2026-11' }
    })
    expect(within(dialog).getByLabelText('Month to plan')).toHaveValue(
      '2026-12'
    )
    fireEvent.change(within(dialog).getByLabelText('Month to plan'), {
      target: { value: '2027-01' }
    })
    expect(
      within(dialog).getByRole('button', { name: 'Plan my month' })
    ).toBeEnabled()
  })

  it('plans the selected month using store choices and custom notes', async () => {
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Plan my month' }))
    fireEvent.change(screen.getByLabelText('Month to plan'), {
      target: { value: '2027-01' }
    })
    const dialog = screen.getByRole('dialog', { name: 'Plan January 2027' })
    expect(
      within(dialog).getByRole('heading', { name: 'Plan January 2027' })
    ).toBeVisible()
    fireEvent.change(within(dialog).getByLabelText(/^Add an offer/), {
      target: { value: 'Free shipping' }
    })
    fireEvent.click(
      await within(dialog).findByRole('checkbox', { name: '10% off, WINTER10' })
    )
    fireEvent.click(
      within(dialog).getByRole('checkbox', { name: 'Tallow Balm' })
    )
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Plan my month' })
    )
    expect(mocks.reply).toHaveBeenCalledWith(
      'Plan January: 13 emails, 6 sales, 4 education, 3 brand stories.',
      expect.stringMatching(
        /2027-01-01 to 2027-01-31[^]*Mix: 13 emails[^]*Offers to promote: 10% off, code WINTER10; Free shipping, not checked yet/
      )
    )
    expect(mocks.reply).toHaveBeenCalledWith(
      expect.not.stringContaining('Use any selected past campaigns'),
      expect.stringContaining('Focus products: Tallow Balm')
    )
  })

  it('says that a plan waits for approval and opens it', () => {
    render(
      <CampaignScreen
        data={{
          ...data,
          waitingPlans: [
            { chat: 'saved', count: 12, month: '2026-12', wholeMonth: true },
            { chat: 'other', count: 3, month: '2027-02', wholeMonth: false }
          ]
        }}
        chat={chat}
        initial={null}
      />
    )
    expect(
      screen.getByText(
        'Your plan of 12 campaigns for December waits for your approval.'
      )
    ).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Open plan' }))
    expect(screen.getByRole('dialog', { name: /^Plan / })).toBeVisible()
  })

  it.each<[string, AskView]>([
    ['arrive', chat],
    ['cannot be read', { kind: 'unread', reason: 'Try again in a minute.' }]
  ])(
    'shows Set up at once and keeps his choices when the chats %s',
    (_, read) => {
      const { rerender } = render(
        <CampaignScreen data={data} chat={null} initial={null} />
      )
      fireEvent.click(screen.getByRole('button', { name: 'Plan my month' }))
      fireEvent.change(screen.getByLabelText('Month to plan'), {
        target: { value: '2027-01' }
      })
      const dialog = screen.getByRole('dialog', { name: 'Plan January 2027' })
      expect(within(dialog).queryByText(/Opening/)).toBeNull()
      fireEvent.change(within(dialog).getByLabelText(/^Add an offer/), {
        target: { value: 'Free shipping' }
      })
      rerender(
        <CampaignScreen
          data={data}
          chat={read}
          initial={{ mode: 'month', date: '2027-01-01' }}
        />
      )
      expect(within(dialog).getByLabelText(/^Add an offer/)).toHaveValue(
        'Free shipping'
      )
      expect(
        within(dialog).getByRole('button', { name: 'Plan my month' })
      ).toBeEnabled()
    }
  )
  it('says a saved month plan is opening while its chat is read', () => {
    render(
      <CampaignScreen
        data={data}
        chat={null}
        initial={{ mode: 'month', date: '2027-01-01', chat: 'saved-chat' }}
      />
    )
    expect(screen.getByText('Opening your plan')).toBeVisible()
    expect(
      within(screen.getByRole('dialog')).queryByRole('button', {
        name: 'Plan my month'
      })
    ).toBeNull()
  })

  it('filters sequences on the Campaigns page without opening the planner', () => {
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    const shelf = screen.getByRole('region', { name: 'Launch a sequence' })
    const search = within(shelf).getByRole('searchbox', {
      name: 'Search sequences'
    })
    fireEvent.change(search, { target: { value: 'restock' } })
    expect(within(shelf).getByRole('button', { name: 'Restock' })).toBeVisible()
    expect(
      within(shelf).queryByRole('button', { name: 'Product drop' })
    ).toBeNull()
    fireEvent.change(search, { target: { value: '' } })
    expect(
      within(shelf).getByRole('button', { name: 'Product drop' })
    ).toBeVisible()
  })
  it('shows the cards the admin set, in the store’s own name, and opens the planner on the one picked', () => {
    const cards = sequenceCards([
      {
        id: 'restock',
        revision: 1,
        card: { ...originalCards.restock, name: 'Back in stock' }
      },
      {
        id: 'sale-event',
        revision: 1,
        card: { ...originalCards['sale-event'], hidden: true }
      }
    ])
    render(
      <CampaignScreen
        data={data}
        chat={chat}
        initial={null}
        sequences={sequenceShelf(cards)}
        cardBrand={{ ...sampleBrand, name: 'Fixture studio' }}
      />
    )
    const shelf = screen.getByRole('region', { name: 'Launch a sequence' })
    expect(within(shelf).queryByRole('button', { name: 'Sale' })).toBeNull()
    expect(
      within(shelf).getByRole('button', { name: 'See all 33' })
    ).toBeVisible()
    const restock = within(shelf).getByRole('button', { name: 'Back in stock' })
    expect(restock).toHaveAccessibleDescription('5 messages in 5 days')
    expect(restock).toHaveTextContent('Fixture studio')
    fireEvent.click(restock)
    const dialog = screen.getByRole('dialog', {
      name: 'Launch a campaign sequence'
    })
    expect(
      within(dialog).getByRole('button', { name: 'Back in stock' })
    ).toHaveAttribute('aria-pressed', 'true')
    expect(
      within(dialog).getAllByRole('button', { description: /messages? in/ })
    ).toHaveLength(4)
  })
  it('never picks a hidden sequence for the owner', () => {
    const cards = sequenceCards([
      {
        id: 'product-drop',
        revision: 1,
        card: { ...originalCards['product-drop'], hidden: true }
      }
    ])
    render(
      <CampaignScreen
        data={data}
        chat={chat}
        initial={null}
        sequences={sequenceShelf(cards)}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'See all 33' }))
    const dialog = screen.getByRole('dialog', {
      name: 'Launch a campaign sequence'
    })
    expect(
      within(dialog).getByRole('button', { name: 'Restock' })
    ).toHaveAttribute('aria-pressed', 'true')
    expect(within(dialog).queryByText('Product drop')).toBeNull()
  })
  it('See all opens every sequence card, with search and types', () => {
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    const section = screen.getByRole('region', { name: 'Launch a sequence' })
    fireEvent.click(within(section).getByRole('button', { name: 'See all 34' }))
    const dialog = screen.getByRole('dialog', {
      name: 'Launch a campaign sequence'
    })
    expect(
      within(dialog).getAllByRole('button', { description: /messages? in/ })
    ).toHaveLength(34)
    fireEvent.change(
      within(dialog).getByRole('searchbox', { name: 'Search sequences' }),
      { target: { value: 'valentine' } }
    )
    expect(
      within(dialog).getByRole('button', { name: /Valentine’s Day/ })
    ).toBeVisible()
    expect(
      within(dialog).queryByRole('button', { name: /Restock/ })
    ).not.toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Holidays' }))
    expect(
      within(dialog).getByRole('button', { name: /Mother’s Day/ })
    ).toBeVisible()
  })
  it('takes the selected competitor design into the quick-question setup', async () => {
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
    fireEvent.click(
      await screen.findByRole('button', { name: 'Steal Drop inspiration' })
    )
    expect(
      screen.getByRole('dialog', { name: 'Steal this email' })
    ).toBeVisible()
    expect(mocks.setup).toHaveBeenLastCalledWith(
      expect.objectContaining({
        seed: expect.objectContaining({ mode: 'steal', reference: id })
      })
    )
    expect(mocks.replace).toHaveBeenCalledWith(
      expect.stringContaining(`reference=${id}`),
      { scroll: false }
    )
  })
  it('opens Holiday designs from the holiday and keeps the day, the offer and the way back', async () => {
    const id = '10000000-0000-4000-8000-000000000001'
    mocks.holiday.mockResolvedValue({
      items: [
        {
          id,
          subject: 'Merry everything',
          source: 'Fixture brand',
          channel: 'email_design',
          html: '<h1>Tree</h1>',
          text: ''
        }
      ],
      error: null
    })
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Christmas Day' }))
    expect(
      screen.getByRole('dialog', { name: 'Holiday designs' })
    ).toBeVisible()
    expect(mocks.holiday).toHaveBeenCalledWith('Christmas Day', '2026-12-25')
    expect(mocks.replace).toHaveBeenLastCalledWith(
      expect.stringContaining('date=2026-12-25&gallery=1&holiday=1'),
      { scroll: false }
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Merry everything' })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Steal this email' }))
    expect(mocks.setup).toHaveBeenLastCalledWith(
      expect.objectContaining({
        opening: expect.objectContaining({ date: '2026-12-25' }),
        seed: expect.objectContaining({
          mode: 'steal',
          reference: id,
          title: 'Christmas Day email',
          brief: expect.stringContaining('December 25'),
          offerCode: null,
          referenceOffer: 'none'
        })
      })
    )
    act(() => mocks.setup.mock.lastCall![0].onBack())
    expect(
      screen.getByRole('dialog', { name: 'Holiday designs' })
    ).toBeVisible()
  })
  it('keeps the holiday on a reload, and sends a holiday that is today on that day', () => {
    const reference = '10000000-0000-4000-8000-000000000001'
    render(
      <CampaignScreen
        data={{ ...data, today: '2026-12-25' }}
        chat={chat}
        initial={{
          mode: 'single',
          date: '2026-12-25',
          reference,
          holiday: true
        }}
      />
    )
    expect(mocks.setup.mock.lastCall![0].seed).toMatchObject({
      mode: 'steal',
      reference,
      title: 'Christmas Day email',
      referenceOffer: 'none',
      date: '2026-12-25'
    })
  })
  it('names every holiday under the date in the list, not with the campaign', () => {
    const card = {
      ...data.cards[0]!,
      id: 'christmas',
      title: 'Christmas letter',
      date: '2026-12-25'
    }
    const { container } = render(
      <CampaignScreen
        data={{
          ...data,
          cards: [card],
          holidays: {
            ...data.holidays!,
            dates: [
              data.holidays!.dates[0]!,
              { ...data.holidays!.dates[0]!, name: 'Store birthday' }
            ]
          }
        }}
        chat={chat}
        initial={null}
        initialView="list"
      />
    )
    expect(container.querySelector('.campaign-list-date')).toHaveTextContent(
      'Fri Dec 25Christmas Day, Store birthday'
    )
    expect(
      container.querySelector('.campaign-list-campaign')
    ).not.toHaveTextContent('Christmas Day')
  })
  it('takes the code chosen for the holiday into the campaign', async () => {
    mocks.setupCall.mockResolvedValue({
      options: { offers: [{ code: 'XMAS20', percent: 20 }] }
    })
    mocks.holiday.mockResolvedValue({
      items: [
        {
          id: '10000000-0000-4000-8000-000000000002',
          subject: 'Merry sale',
          source: 'Fixture brand',
          channel: 'email_design',
          html: '<h1>Tree</h1>',
          text: ''
        }
      ],
      error: null
    })
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Christmas Day' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    expect(
      await screen.findByRole('combobox', { name: 'Discount code' })
    ).toHaveValue('XMAS20')
    fireEvent.click(await screen.findByRole('button', { name: 'Merry sale' }))
    fireEvent.click(screen.getByRole('button', { name: 'Steal this email' }))
    const { seed } = mocks.setup.mock.lastCall![0]
    expect(seed).toMatchObject({ offerCode: 'XMAS20' })
    expect(seed.referenceOffer).toBeUndefined()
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

  it('CAMP-NEXT-001: Create email opens the designs with Describe answered', async () => {
    const idea = {
      key: 'date:2026-12-25',
      kind: 'date',
      title: 'Christmas Day',
      why: 'Nothing on your calendar mentions it.',
      date: '2026-12-18',
      audience: 'Engaged 90 days',
      people: 900,
      offer: null,
      money: null,
      products: [{ id: 'p1', title: 'Cap' }],
      answers: {
        topic: 'holiday',
        productIds: ['p1'],
        offer: null,
        audience: 'S1',
        message: 'Say why our products fit this day.',
        date: '2026-12-18',
        time: '09:00',
        channel: 'email_design',
        title: 'Christmas Day',
        holiday: { name: 'Christmas Day', date: '2026-12-25' }
      }
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          state: 'ready',
          ideas: [idea],
          problem: null,
          stale: false,
          refreshing: false
        })
      }))
    )
    mocks.holiday.mockResolvedValue({
      items: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          subject: 'Merry everything',
          source: 'A brand',
          channel: 'email_design',
          html: '<p>Hi</p>',
          text: ''
        }
      ],
      error: null
    })
    mocks.setupCall.mockResolvedValue({
      options: {
        timezone: 'UTC',
        products: [{ id: 'p1', title: 'Cap' }],
        offers: [],
        audiences: [{ id: 'S1', label: 'Engaged 90 days' }]
      }
    })
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    // Closed until he asks for it, above the calendar (CAMP-MOVE-001).
    expect(
      screen.queryByRole('region', { name: 'What to send next' })
    ).not.toBeInTheDocument()
    const pill = screen.getByRole('button', { name: 'GROS suggests' })
    fireEvent.click(pill)
    expect(pill).toHaveAttribute('aria-expanded', 'true')
    const next = await screen.findByRole('region', {
      name: 'What to send next'
    })
    fireEvent.click(
      await within(next).findByRole('button', { name: 'Create email' })
    )
    const dialog = await screen.findByRole('dialog')
    expect(mocks.holiday).toHaveBeenCalledWith('Christmas Day', '2026-12-25')
    fireEvent.click(
      await within(dialog).findByRole('button', { name: 'Merry everything' })
    )
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Use this design' })
    )
    expect(mocks.setup).toHaveBeenLastCalledWith(
      expect.objectContaining({
        seed: expect.objectContaining({
          title: 'Christmas Day',
          brief: 'Holiday message. Say why our products fit this day.',
          productIds: ['p1'],
          audience: 'S1',
          offerCode: null,
          date: '2026-12-18',
          time: '09:00',
          reference: '00000000-0000-4000-8000-000000000001'
        })
      })
    )
    vi.unstubAllGlobals()
  })
})

describe('moving a campaign on the calendar', () => {
  const movable: CampaignPageData = {
    ...data,
    cards: data.cards.map((c) =>
      c.id === 'scheduled'
        ? { ...c, move: { kind: 'provider', live: true } }
        : c.id === 'draft'
          ? { ...c, move: { kind: 'build', live: false } }
          : c
    )
  }
  const open = () =>
    render(<CampaignScreen data={movable} chat={chat} initial={null} />)
  const choose = (title: string) =>
    fireEvent.click(
      screen.getByRole('button', { name: `Move ${title} to another day` })
    )
  const day = (name: RegExp) => screen.getByRole('button', { name })

  it('moves a draft with two clicks, and puts it back', async () => {
    mocks.move.mockResolvedValue({ state: 'placed' })
    open()
    choose('Founder note')
    expect(screen.getByText(/Click the new day/)).toBeVisible()
    // Days that passed, and its own day, are not offered.
    expect(
      screen.queryByRole('button', { name: /^Move to .*December 7/ })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /^Move to .*December 16/ })
    ).not.toBeInTheDocument()
    fireEvent.click(day(/^Move to .*December 18/))
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await vi.waitFor(() => expect(mocks.move).toHaveBeenCalledTimes(2))
    expect(mocks.move.mock.calls.map(([x]) => [x.from, x.date])).toEqual([
      ['2026-12-16', '2026-12-18'],
      ['2026-12-18', '2026-12-16']
    ])
  })
  it('asks before it moves a campaign that is scheduled in Klaviyo', async () => {
    mocks.move.mockResolvedValue({ error: 'Klaviyo did not answer.' })
    open()
    choose('Collection launch')
    fireEvent.click(day(/^Move to .*December 18/))
    const bar = screen.getByRole('group', { name: 'Move campaign' })
    expect(bar).toHaveTextContent('It moves in Klaviyo too.')
    expect(mocks.move).not.toHaveBeenCalled()
    fireEvent.click(within(bar).getByRole('button', { name: 'Move' }))
    expect(await screen.findByText('Klaviyo did not answer.')).toBeVisible()
    expect(mocks.move).toHaveBeenCalledWith({
      id: 'scheduled',
      from: '2026-12-15',
      date: '2026-12-18',
      confirmed: true
    })
  })
  it('asks when a draft was scheduled since the page was read', async () => {
    mocks.move.mockResolvedValue({ state: 'confirm' })
    open()
    choose('Founder note')
    fireEvent.click(day(/^Move to .*December 18/))
    expect(
      await screen.findByRole('group', { name: 'Move campaign' })
    ).toHaveTextContent('It moves in Klaviyo too.')
    expect(mocks.move.mock.calls[0]![0].confirmed).toBe(false)
  })
  it('stops choosing with Escape', () => {
    open()
    choose('Founder note')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByText(/Click the new day/)).not.toBeInTheDocument()
  })
  it('offers no move to staff or for a campaign that cannot move', () => {
    render(<CampaignScreen data={data} chat={chat} initial={null} />)
    expect(
      screen.queryByRole('button', { name: /to another day/ })
    ).not.toBeInTheDocument()
  })
})
