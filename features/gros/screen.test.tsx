import {
  cleanup,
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
import { installDialogPolyfill } from '@/tests/helpers/dialog-polyfill'

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => router
}))
vi.mock('./agent-action', () => ({ askAssistant: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('./actions', () => ({
  grosAction: vi.fn(async () => ({
    message:
      'Conversation operation persisted. Inspect its exact proposal and campaign state.'
  }))
}))

import AskError from '@/app/(gros)/gros/error'
import AskLoading from '@/app/(gros)/gros/loading'
import type { AskView, ChatProposal, OpenChat } from './read-model'
import { askAssistant } from './agent-action'
import { grosAction } from './actions'
import { plainAnswer } from './gros-button'
import { HomePromptProvider } from '@/features/home/prompt-context'
import { useHomePrompt } from '@/features/home/prompt-context'
import { AskContent, AskScreen } from './screen'
import { Conversation } from './conversation'

beforeAll(installDialogPolyfill)
beforeEach(() => {
  router.replace.mockClear()
  router.refresh.mockClear()
  vi.mocked(askAssistant).mockReset()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const chatA = '00000000-0000-4000-8000-00000000000a'
const chatB = '00000000-0000-4000-8000-00000000000b'

const proposal = (over: Partial<ChatProposal> = {}): ChatProposal => ({
  id: 'p1',
  kind: 'edit_goal',
  title: 'Goal change',
  status: 'pending',
  state: 'Waiting for you',
  consequence: 'The goal of Winter sale changes.',
  payload: '{\n  "goal": "Bring back past buyers"\n}',
  ends: 'Nov 24, 2026 · 10:10 AM',
  hash: 'a'.repeat(64),
  canDecide: true,
  ...over
})
const open = (over: Partial<OpenChat> = {}): OpenChat => ({
  id: chatA,
  title: 'Winter questions',
  shared: false,
  mine: true,
  messages: [
    { id: 'm1', fromGros: false, byYou: true, body: 'Where is Winter sale?' },
    { id: 'm2', fromGros: true, byYou: false, body: 'Next step: design.' }
  ],
  earlier: null,
  paged: false,
  proposals: [],
  ...over
})
const ready = (
  over: Partial<Extract<AskView, { kind: 'ready' }>> = {}
): Extract<AskView, { kind: 'ready' }> => ({
  kind: 'ready',
  owner: true,
  chats: [
    { id: chatA, title: 'Winter questions', shared: false, mine: true },
    { id: chatB, title: 'Team plan', shared: true, mine: false }
  ],
  open: open(),
  missing: false,
  campaigns: [{ id: 'c1', title: 'Winter sale' }],
  references: [{ id: 'ref-1', subject: 'Rival winter sale' }],
  ...over
})

describe('Conversational Ask GROS', () => {
  it('keeps the selected campaign date in free-form chat and preserves the retry request', async () => {
    const view = ready({ open: null })
    if (view.kind !== 'ready') throw new Error('Ready chat required')
    vi.mocked(askAssistant)
      .mockResolvedValueOnce({ error: 'Try again' })
      .mockResolvedValueOnce({
        chat: chatA,
        turn: '00000000-0000-4000-8000-000000000101'
      })
    render(
      <Conversation
        view={view}
        assistant="GROS"
        proposals={null}
        embedded={{
          base: '/plan?mode=single&date=2026-12-25',
          title: 'What should we send?',
          context: 'Help me plan one campaign for 2026-12-25.'
        }}
      />
    )
    const user = userEvent.setup()
    await user.type(
      screen.getByRole('textbox', { name: 'Your question' }),
      'A founder note, please.'
    )
    await user.click(screen.getByRole('button', { name: 'Send' }))
    await screen.findByText('Try again')
    const first = vi.mocked(askAssistant).mock.calls[0]![0]
    expect(first).toMatchObject({
      question: 'A founder note, please.',
      context: 'Help me plan one campaign for 2026-12-25.'
    })
    expect(screen.getByLabelText('Your question')).toHaveValue(
      'A founder note, please.'
    )
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(vi.mocked(askAssistant).mock.calls[1]![0]).toEqual(first)
    expect(router.replace).toHaveBeenCalledWith(
      `/plan?mode=single&date=2026-12-25&chat=${chatA}`,
      { scroll: false }
    )
  })
  it('offers follow-up suggestions from the latest reply without sending them', async () => {
    const answer = (text: string, followUps: string[]) =>
      JSON.stringify({
        format: 'gros-answer-v1',
        blocks: [{ type: 'text', text }],
        source: 'Saved campaign data.',
        followUps
      })
    render(
      <AskContent
        view={ready({
          open: open({
            messages: [
              {
                id: 'old-assistant',
                fromGros: true,
                byYou: false,
                body: answer('Earlier reply', ['Open the old calendar'])
              },
              {
                id: 'recent-user',
                fromGros: false,
                byYou: true,
                body: 'What should we improve?'
              },
              {
                id: 'recent-assistant',
                fromGros: true,
                byYou: false,
                body: answer('Start with the audience.', [
                  'Compare the two segments',
                  'Compare the two segments'
                ])
              }
            ]
          })
        })}
        home
      />
    )
    expect(
      screen.queryByRole('button', { name: 'Open the old calendar' })
    ).not.toBeInTheDocument()
    await userEvent.click(
      screen.getByRole('button', { name: 'Compare the two segments' })
    )
    expect(screen.getByLabelText('Your question')).toHaveValue(
      'Compare the two segments'
    )
    expect(askAssistant).not.toHaveBeenCalled()
  })
  it('keeps earlier and latest messages in the same campaign modal', () => {
    const view = ready({ open: open({ earlier: 101, paged: true }) })
    const base = '/plan?month=2026-12&mode=single&date=2026-12-25'
    render(
      <Conversation
        view={view}
        assistant="GROS"
        proposals={null}
        embedded={{ base, title: 'What should we send?' }}
      />
    )
    expect(
      screen.getByRole('link', { name: 'Show earlier messages' })
    ).toHaveAttribute('href', `${base}&chat=${chatA}&before=101`)
    expect(
      screen.getByRole('link', { name: 'Show latest messages' })
    ).toHaveAttribute('href', `${base}&chat=${chatA}`)
    expect(
      screen.queryByRole('textbox', { name: 'Your question' })
    ).not.toBeInTheDocument()
  })
  it('opens an existing campaign revision with editing choices instead of launch ideas', async () => {
    render(
      <Conversation
        view={ready({ open: null })}
        assistant="GROS"
        proposals={null}
        embedded={{
          base: '/plan?mode=single',
          context: 'Keep the existing campaign audience and design.',
          title: 'What would you like to change?',
          compact: true,
          revision: true
        }}
      />
    )
    expect(
      screen.queryByRole('button', { name: 'Gift cards' })
    ).not.toBeInTheDocument()
    await userEvent.click(
      screen.getByRole('button', { name: 'Shorten the copy' })
    )
    expect(
      screen.getByRole('textbox', { name: 'What would you like to change?' })
    ).toHaveValue('Shorten the copy')
    expect(askAssistant).not.toHaveBeenCalled()
  })
  it('shows a completed follow-up while refreshed messages still contain its placeholder', async () => {
    const firstTurn = '00000000-0000-4000-8000-000000000101'
    const secondTurn = '00000000-0000-4000-8000-000000000102'
    const priorMessages = [
      { id: 'm1', fromGros: false, byYou: true, body: 'First question' },
      {
        id: 'm2',
        fromGros: true,
        byYou: false,
        body: 'First completed reply',
        turn: firstTurn
      }
    ]
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        json: async () => ({
          id: url.endsWith(firstTurn) ? firstTurn : secondTurn,
          chat: chatA,
          status: 'succeeded',
          progress: 'Reply ready',
          body: url.endsWith(firstTurn)
            ? 'First completed reply'
            : 'Second completed reply',
          canResume: false
        })
      }))
    )
    vi.mocked(askAssistant).mockResolvedValueOnce({
      chat: chatA,
      turn: secondTurn
    })
    const { rerender } = render(
      <AskScreen view={ready({ open: open({ messages: priorMessages }) })} />
    )
    await waitFor(() => expect(router.refresh).toHaveBeenCalled())
    const user = userEvent.setup()
    await user.type(
      screen.getByLabelText('Your question'),
      'Follow-up question'
    )
    await user.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(screen.getByText('Second completed reply')).toBeVisible()
    )
    rerender(
      <AskScreen
        view={ready({
          open: open({
            messages: [
              ...priorMessages,
              {
                id: 'm3',
                fromGros: false,
                byYou: true,
                body: 'Follow-up question'
              },
              {
                id: 'm4',
                fromGros: true,
                byYou: false,
                body: 'Reading your question…',
                turn: secondTurn
              }
            ]
          })
        })}
      />
    )
    expect(screen.getByText('Second completed reply')).toBeVisible()
    expect(screen.queryByText('Reading your question…')).toBeNull()
    expect(router.replace).not.toHaveBeenCalled()
  })
  it('opens a newly saved chat without racing a refresh of the old address', async () => {
    vi.mocked(askAssistant).mockResolvedValueOnce({
      chat: chatA,
      turn: '00000000-0000-4000-8000-000000000101'
    })
    const fetch = vi.fn(async (url: string) => ({
      ok: false,
      json: async () => ({ url })
    }))
    vi.stubGlobal('fetch', fetch)
    render(<AskScreen view={ready({ chats: [], open: null })} />)
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Your question'), 'A new question')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(`/gros?chat=${chatA}`, {
        scroll: false
      })
    )
    expect(router.refresh).not.toHaveBeenCalled()
    expect(
      fetch.mock.calls.some(([url]) =>
        String(url).startsWith('/api/v1/gros/turns/')
      )
    ).toBe(false)
  })
  it('fills in a question another screen asked for, for a new chat only', () => {
    const { unmount } = render(
      <AskScreen
        view={ready({ chats: [], open: null })}
        draft="Break down Northwind's emails"
      />
    )
    expect(screen.getByLabelText('Your question')).toHaveValue(
      "Break down Northwind's emails"
    )
    // Nothing is sent until the owner presses Send.
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
    unmount()
    render(
      <AskScreen
        view={ready({ open: open() })}
        draft="Break down Northwind's emails"
      />
    )
    expect(screen.getByLabelText('Your question')).toHaveValue('')
  })
  it('starts with a prompt and task starters without requiring a chat name or campaign', async () => {
    render(<AskScreen view={ready({ chats: [], open: null, campaigns: [] })} />)
    expect(
      screen.getByRole('heading', { name: 'What can I help you do?' })
    ).toBeInTheDocument()
    expect(screen.queryByLabelText('Chat name')).toBeNull()
    expect(screen.queryByLabelText('Request')).toBeNull()
    expect(screen.getByLabelText('Your question')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    await userEvent.click(
      screen.getByRole('button', { name: /Understand results/ })
    )
    expect(screen.getByLabelText('Your question')).toHaveValue(
      'Compare revenue and repeat purchases for the last two complete months. Explain how you calculated them.'
    )
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
  })
  it('keeps history behind a button and preserves explicit sharing controls', async () => {
    render(<AskScreen view={ready()} />)
    expect(
      screen.queryByRole('navigation', { name: 'Conversations' })
    ).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Chat history' }))
    const chats = within(
      screen.getByRole('navigation', { name: 'Conversations' })
    ).getAllByRole('link')
    expect(chats[0]).toHaveAttribute('aria-current', 'page')
    expect(chats[1]).toHaveTextContent('Shared')
    expect(
      screen.getByRole('button', { name: 'Share chat' })
    ).toBeInTheDocument()
  })
  it('sends the first message without a campaign, shows progress immediately and keeps failed input', async () => {
    const user = userEvent.setup()
    let settle!: (r: { error: string }) => void
    vi.mocked(askAssistant).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settle = resolve
        })
    )
    render(<AskScreen view={ready({ chats: [], open: null, campaigns: [] })} />)
    await user.type(
      screen.getByLabelText('Your question'),
      'Show my campaign status'
    )
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(screen.getByRole('status')).toHaveTextContent(
      'Reading your question'
    )
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    expect(screen.getByLabelText('Your question')).toHaveValue('')
    expect(askAssistant).toHaveBeenCalledWith(
      expect.objectContaining({
        chat: null,
        campaign: null,
        question: 'Show my campaign status'
      })
    )
    settle({ error: 'Please try again.' })
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Please try again.')
    )
    expect(screen.getByLabelText('Your question')).toHaveValue(
      'Show my campaign status'
    )
  })
  it('uses the same request id after a failed attempt and Shift Enter does not submit', async () => {
    vi.mocked(askAssistant)
      .mockClear()
      .mockResolvedValue({ error: 'Try again' })
    const user = userEvent.setup()
    render(<AskScreen view={ready()} />)
    await user.type(screen.getByLabelText('Your question'), 'Show status')
    await user.keyboard('{Shift>}{Enter}{/Shift}')
    expect(askAssistant).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    const first = vi.mocked(askAssistant).mock.calls[0]![0]
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(vi.mocked(askAssistant).mock.calls[1]![0]).toEqual(first)
  })
  it('keeps the input focused on attachments and sending, with settings and hints removed', () => {
    render(<AskScreen view={ready({ owner: false, references: [] })} />)
    const form = within(screen.getByRole('form', { name: 'Message GROS' }))
    expect(
      form.getAllByRole('button').map((b) => b.getAttribute('aria-label'))
    ).toEqual(['Attach files', 'Send'])
    expect(screen.queryByText('Workspace context')).toBeNull()
    expect(
      screen.queryByText('Enter to send · Shift + Enter for a new line')
    ).toBeNull()
    expect(screen.queryByText('Campaign actions')).toBeNull()
  })
  it('uploads a CSV, permits a file-only question and retains the attachment after a failed send', async () => {
    const user = userEvent.setup(),
      id = '00000000-0000-4000-8000-000000000110'
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          id,
          name: 'sales.csv',
          mediaType: 'text/csv',
          bytes: 10
        })
      }))
    )
    vi.mocked(askAssistant).mockResolvedValueOnce({ error: 'Try again' })
    render(<AskScreen view={ready({ open: null, chats: [] })} />)
    await user.upload(
      screen.getByLabelText('Choose attachments'),
      new File(['a,b\n1,2'], 'sales.csv', { type: 'text/csv' })
    )
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
    )
    expect(screen.getByText('sales.csv')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(askAssistant).toHaveBeenCalledWith(
        expect.objectContaining({
          attachments: [id],
          question: 'Analyze the attached files.'
        })
      )
    )
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Try again')
    )
    expect(
      screen.getByRole('list', { name: 'Attached files' })
    ).toHaveTextContent('sales.csv')
    await user.click(screen.getByRole('button', { name: 'Remove sales.csv' }))
    expect(screen.queryByRole('list', { name: 'Attached files' })).toBeNull()
  })

  it('pages messages and retains the newest and earlier links', () => {
    const { rerender } = render(
      <AskScreen view={ready({ open: open({ earlier: 51 }) })} />
    )
    expect(
      screen.getByRole('link', { name: 'Show earlier messages' })
    ).toHaveAttribute('href', `/gros?chat=${chatA}&before=51`)
    rerender(
      <AskScreen view={ready({ open: open({ messages: [], paged: true }) })} />
    )
    expect(
      screen.getByRole('link', { name: 'Show latest messages' })
    ).toHaveAttribute('href', `/gros?chat=${chatA}`)
  })
  it('shows each proposal’s exact change; only the asker confirms or rejects', () => {
    render(
      <AskScreen
        view={ready({
          open: open({
            proposals: [
              proposal(),
              proposal({ id: 'p2', canDecide: true, title: 'Reference' }),
              proposal({
                id: 'p3',
                canDecide: false,
                state: 'Waiting for the person who asked'
              }),
              proposal({
                id: 'p4',
                status: 'confirmed',
                state: 'Confirmed',
                ends: null,
                canDecide: false
              })
            ]
          })
        })}
      />
    )
    const items = within(
      screen.getByRole('list', { name: 'Proposals' })
    ).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent(
      'Waiting for you · Ends Nov 24, 2026 · 10:10 AM'
    )
    expect(items[0]).toHaveTextContent('Needs you')
    expect(items[0]!.querySelector('pre')).toHaveTextContent(
      '"goal": "Bring back past buyers"'
    )
    expect(
      within(items[0]!).getByRole('button', {
        name: 'Confirm change: Goal change'
      })
    ).toHaveClass('bg-[var(--forest)]')
    // One main button: the next ones are outline.
    expect(
      within(items[1]!).getByRole('button', {
        name: 'Confirm change: Reference'
      })
    ).not.toHaveClass('bg-[var(--forest)]')
    expect(
      within(items[0]!).getByRole('button', {
        name: 'Reject change: Goal change'
      })
    ).toBeInTheDocument()
    expect(within(items[2]!).queryAllByRole('button')).toHaveLength(0)
    expect(items[2]).toHaveTextContent('Waiting for the person who asked')
    expect(items[3]).toHaveTextContent('Confirmed')
    expect(items[3]).not.toHaveTextContent('Ends')
  })

  it('asks first before confirming a change that reaches Klaviyo', async () => {
    const user = userEvent.setup()
    vi.mocked(grosAction).mockClear()
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(
      <AskScreen
        view={ready({
          open: open({
            proposals: [
              proposal({ kind: 'schedule', title: 'Scheduling' }),
              proposal({ id: 'p2', kind: 'cancel', title: 'Cancellation' })
            ]
          })
        })}
      />
    )
    await user.click(
      screen.getByRole('button', { name: 'Confirm change: Scheduling' })
    )
    expect(ask).toHaveBeenLastCalledWith(
      'Schedule this email? GROS records the request; Klaviyo still has to accept it.'
    )
    await user.click(
      screen.getByRole('button', { name: 'Confirm change: Cancellation' })
    )
    expect(ask).toHaveBeenLastCalledWith(
      'Cancel this email? GROS records the cancellation; Klaviyo still has to accept it.'
    )
    // No stops it; a goal change is confirmed without asking.
    expect(grosAction).not.toHaveBeenCalled()
    ask.mockRestore()
  })

  it('only lets the creator change chat visibility', () => {
    render(
      <AskScreen view={ready({ open: open({ mine: false, shared: true }) })} />
    )
    expect(screen.queryByRole('button', { name: 'Make private' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Share chat' })).toBeNull()
  })
  it('shows missing chat and unread states without leaking message content', () => {
    const { rerender } = render(
      <AskScreen view={ready({ open: null, missing: true })} />
    )
    expect(
      screen.getByRole('heading', { name: 'Chat not available' })
    ).toBeInTheDocument()
    expect(screen.queryByLabelText('Your question')).toBeNull()
    rerender(<AskScreen view={{ kind: 'unread', reason: 'They are safe.' }} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Chats did not open')
  })
  it('opens and fails with Ask GROS current in the top bar', async () => {
    const { unmount } = render(<AskLoading />)
    expect(screen.getByText('Opening your chats')).toBeInTheDocument()
    unmount()
    const retry = vi.fn()
    render(<AskError retry={retry} />)
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalled()
  })
  it('keeps action feedback in plain words', () => {
    const f = new FormData()
    f.set('kind', 'visibility')
    expect(plainAnswer(f, { message: 'persisted' })).toEqual({
      message: 'Saved.'
    })
  })
})

function ChooseIdea() {
  const prompt = useHomePrompt()
  return (
    <button
      onClick={() => prompt?.choose('Draft an email from a verified review')}
    >
      Prepare a brief
    </button>
  )
}

describe('Ask GROS on Home', () => {
  it('protects an unsent draft when a setup brief is chosen and only replaces on explicit choice', async () => {
    render(
      <HomePromptProvider>
        <AskContent view={ready({ open: null })} home />
        <ChooseIdea />
      </HomePromptProvider>
    )
    const composer = screen.getByLabelText('Your question')
    await userEvent.type(composer, 'Keep my unfinished email')
    await userEvent.click(
      screen.getByRole('button', { name: 'Prepare a brief' })
    )
    expect(composer).toHaveValue('Keep my unfinished email')
    await userEvent.click(screen.getByRole('button', { name: 'Keep my draft' }))
    expect(composer).toHaveValue('Keep my unfinished email')
    await userEvent.click(
      screen.getByRole('button', { name: 'Prepare a brief' })
    )
    await userEvent.click(screen.getByRole('button', { name: 'Use new brief' }))
    expect(composer).toHaveValue('Draft an email from a verified review')
    expect(askAssistant).not.toHaveBeenCalled()
  })

  it('brings a chosen idea into the composer without submitting it', async () => {
    const rendered = render(
      <HomePromptProvider>
        <AskContent key="first" view={ready({ open: null })} home />
        <ChooseIdea />
      </HomePromptProvider>
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Prepare a brief' })
    )
    expect(
      (screen.getByLabelText('Your question') as HTMLTextAreaElement).value
    ).toContain('verified review')
    expect(screen.getByLabelText('Your question')).toHaveFocus()
    expect(askAssistant).not.toHaveBeenCalled()
    rendered.rerender(
      <HomePromptProvider>
        <AskContent key="new" view={ready({ open: null })} home />
        <ChooseIdea />
      </HomePromptProvider>
    )
    expect(screen.getByLabelText('Your question')).toHaveValue('')
  })

  it('protects a file-only draft and retains attachments when a new brief is explicitly accepted', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          id: '00000000-0000-4000-8000-000000000110',
          name: 'sales.csv',
          mediaType: 'text/csv',
          bytes: 7
        })
      }))
    )
    render(
      <HomePromptProvider>
        <AskContent view={ready({ open: null })} home />
        <ChooseIdea />
      </HomePromptProvider>
    )
    await userEvent.upload(
      screen.getByLabelText('Choose attachments'),
      new File(['a,b\n1,2'], 'sales.csv', { type: 'text/csv' })
    )
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Prepare a brief' })
    )
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Your attached files will stay attached.'
    )
    expect(screen.getByLabelText('Your question')).toHaveValue('')
    await userEvent.click(screen.getByRole('button', { name: 'Use new brief' }))
    expect(
      screen.getByRole('list', { name: 'Attached files' })
    ).toHaveTextContent('sales.csv')
    expect(screen.getByLabelText('Your question')).toHaveValue(
      'Draft an email from a verified review'
    )
    expect(askAssistant).not.toHaveBeenCalled()
  })

  it('protects a typed draft from the Home quick starters too', async () => {
    render(<AskContent view={ready({ open: null })} home />)
    await userEvent.type(
      screen.getByLabelText('Your question'),
      'Still working on this'
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Pick an email to send' })
    )
    await userEvent.click(
      screen.getByRole('button', { name: /Product spotlight/ })
    )
    await userEvent.click(screen.getByRole('button', { name: 'Keep my draft' }))
    expect(screen.getByLabelText('Your question')).toHaveValue(
      'Still working on this'
    )
    expect(askAssistant).not.toHaveBeenCalled()
  })

  it('starts a saved conversation on Home and keeps history links there', async () => {
    vi.mocked(askAssistant).mockResolvedValue({
      chat: chatA,
      turn: 'turn-home'
    })
    render(<AskContent view={ready({ open: null })} home />)
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Your question' }),
      'Help me plan my next campaigns'
    )
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(`/home?chat=${chatA}`, {
        scroll: false
      })
    )
    expect(router.refresh).not.toHaveBeenCalled()
    cleanup()
    render(<AskContent view={ready()} home />)
    await userEvent.click(screen.getByRole('button', { name: 'Chat history' }))
    expect(screen.getByRole('link', { name: /Team plan/ })).toHaveAttribute(
      'href',
      `/home?chat=${chatB}`
    )
    expect(screen.getByRole('link', { name: 'New chat' })).toHaveAttribute(
      'href',
      '/home'
    )
  })
})
