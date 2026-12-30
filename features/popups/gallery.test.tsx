import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from '@testing-library/react'

const mocks = vi.hoisted(() => ({ choose: vi.fn(), status: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() })
}))
vi.mock('./actions', () => ({
  chooseStyle: mocks.choose,
  setBrandPopupStatus: mocks.status
}))

import { installDialogPolyfill } from '@/tests/helpers/dialog-polyfill'
import { styleForWords, takeFirstRequest } from './first-request'
import {
  PopupsConnect,
  PopupsDisconnected,
  PopupsScreen,
  rowNumbers,
  stateWord,
  type GalleryItem,
  type PopupRow
} from './gallery'

const row = (extra: Partial<PopupRow> = {}): PopupRow => ({
  id: 'p1',
  name: 'Welcome popup',
  state: 'Draft: not on your website',
  style: 'Welcome v1',
  detail: '15% off · every page but checkout',
  counts: 'No visits recorded yet',
  ...extra
})
const design = (extra: Partial<GalleryItem>): GalleryItem => ({
  id: 'cards',
  version: 2,
  title: 'Nine cards',
  bestFor: 'Card game — most sign-ups for discount offers',
  description: '',
  category: 'game',
  tags: [],
  coverUrl: null,
  preview: '<p>popup</p>',
  code: null,
  missing: [],
  ...extra
})
const designs = [
  design({}),
  design({
    id: 'ask',
    title: 'Ask first',
    bestFor: 'Ask first — learn what visitors want',
    category: 'questions',
    recommended: true
  })
]

beforeEach(() => {
  installDialogPolyfill()
  vi.clearAllMocks()
  sessionStorage.clear()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the popup rows', () => {
  it('say the state in one word', () => {
    expect(stateWord('Draft: not on your website')).toBe('Draft')
    expect(stateWord('Live: Klaviyo shows it on your website')).toBe('Live')
    expect(stateWord('Waiting: published in GROS, not in Klaviyo yet.')).toBe(
      'Waiting'
    )
    expect(stateWord('Paused: your website does not show it')).toBe('Off')
    expect(stateWord('Archived')).toBe('Archived')
  })

  it('read three numbers from the count words', () => {
    expect(rowNumbers('1240 views · 86 sign-ups · 6.9% converted')).toEqual({
      views: '1,240',
      signups: '86',
      rate: '6.9%'
    })
    expect(rowNumbers('No visits recorded yet')).toEqual({
      views: '0',
      signups: '0',
      rate: '—'
    })
  })

  it('give each popup the one thing to do next', () => {
    render(
      <PopupsScreen
        popups={[
          row({ id: 'live', name: 'A', state: 'Live: your store shows it' }),
          row({ id: 'ready', name: 'B', ready: true }),
          row({ id: 'draft', name: 'C', ready: false }),
          row({ id: 'off', name: 'D', state: 'Off: not shown' })
        ]}
        gallery={[]}
        canEdit
      />
    )
    const link = (name: string) => screen.getByRole('link', { name })
    expect(link('Open: A')).toHaveAttribute('href', '/popups/live')
    expect(link('Go live: B')).toHaveAttribute('href', '/popups/ready/ready')
    expect(link('Finish it: C')).toHaveAttribute('href', '/popups/draft')
    expect(link('Turn on: D')).toHaveAttribute('href', '/popups/off/ready')
  })

  it('show emails, the rate and the lift, and never an empty number', () => {
    render(
      <PopupsScreen
        popups={[
          row({
            state: 'Live: your store shows it',
            counts: '1240 views · 86 sign-ups · 6.9% converted',
            lift: '+12% since launch',
            testing: 'Testing now: Headline, 40% done',
            sees: ['open', 'ask', 'email', 'reward']
          }),
          row({ id: 'p2', name: 'New one' })
        ]}
        gallery={[]}
        canEdit
      />
    )
    const [, first, second] = screen.getAllByRole('row')
    expect(first).toHaveTextContent('86 emails · 6.9% sign up')
    expect(first).toHaveTextContent('+12% since launch')
    expect(first).toHaveTextContent('Testing now: Headline, 40% done')
    expect(first).toHaveTextContent(
      'small button, then questions, then email, then code'
    )
    expect(second).toHaveTextContent('Not live yet')
    expect(screen.getByText(/86 new emails/)).toBeVisible()
  })

  it('say what needs the owner before anything else', () => {
    render(
      <PopupsScreen
        popups={[
          row({
            testing: 'Testing now: Headline, 40% done',
            alert: 'Its code WELCOME20 is no longer active.'
          })
        ]}
        gallery={[]}
        canEdit
      />
    )
    expect(screen.getByText(/WELCOME20 is no longer active/)).toBeVisible()
    expect(screen.queryByText(/Testing now/)).not.toBeInTheDocument()
  })
})

describe('making a popup', () => {
  it('puts GROS’s pick first and makes a popup from one tap', async () => {
    mocks.choose.mockResolvedValue({ error: 'Try again.' })
    render(<PopupsScreen popups={[]} gallery={designs} canEdit />)
    const list = screen.getByRole('list', { name: 'Popup styles' })
    const cards = within(list).getAllByRole('button', { name: /^Use this: / })
    expect(cards[0]).toHaveAccessibleName('Use this: Ask first')
    // Looking at the steps makes nothing.
    fireEvent.click(
      within(list).getByRole('button', { name: 'See the steps: Nine cards' })
    )
    expect(screen.getByRole('dialog')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Close the steps' }))
    expect(mocks.choose).not.toHaveBeenCalled()
    expect(cards[1]).toHaveTextContent('Most sign-ups for discount offers')
    fireEvent.click(cards[1]!)
    await screen.findByText('Try again.')
    expect(mocks.choose).toHaveBeenCalledWith('cards', 2)
  })

  it('picks the closest design from the words and hands them to its chat', async () => {
    mocks.choose.mockResolvedValue(undefined)
    render(<PopupsScreen popups={[]} gallery={designs} canEdit />)
    fireEvent.change(screen.getByLabelText('Describe your popup'), {
      target: { value: 'Let them play a game for 15% off' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Build it' }))
    await waitFor(() => expect(mocks.choose).toHaveBeenCalledWith('cards', 2))
    expect(takeFirstRequest()).toBe('Let them play a game for 15% off')
    // Read once: a reload never sends it again.
    expect(takeFirstRequest()).toBe('')
  })

  it('falls back to GROS’s pick when the words name no kind', () => {
    expect(styleForWords('something nice for winter', designs)?.id).toBe('ask')
    expect(styleForWords('use Nine cards please', designs)?.id).toBe('cards')
    expect(styleForWords('anything', [])).toBeNull()
  })

  it('keeps building away from staff', () => {
    render(<PopupsScreen popups={[]} gallery={designs} canEdit={false} />)
    expect(screen.queryByLabelText('Describe your popup')).toBeNull()
    expect(
      screen.getByRole('button', { name: 'Use this: Ask first' })
    ).toBeDisabled()
  })
})

describe('without Klaviyo', () => {
  it('shows only Connect when there is no popup yet', () => {
    render(<PopupsConnect connectHref="/connections" />)
    expect(
      screen.getByRole('link', { name: 'Connect Klaviyo' })
    ).toHaveAttribute('href', '/connections')
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('keeps a live popup in reach and locks only building', async () => {
    mocks.status.mockResolvedValue({ message: 'Off.' })
    render(
      <PopupsDisconnected
        popups={[
          row({ state: 'Live: your store shows it' }),
          row({ id: 'p2', name: 'Next one', ready: true })
        ]}
        waiting={38}
        canEdit
        connectHref="/connections"
      />
    )
    expect(screen.getByText(/38 new emails are safe in GROS/)).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Open: Welcome popup' })
    ).toHaveAttribute('href', '/popups/p1')
    expect(screen.getByRole('link', { name: 'Open: Next one' })).toBeVisible()
    const off = screen.getAllByRole('button', { name: 'Turn off' })
    expect(off).toHaveLength(1)
    fireEvent.click(off[0]!)
    await waitFor(() =>
      expect(mocks.status).toHaveBeenCalledWith('p1', 'pause')
    )
    expect(
      screen.getByText('Reconnect Klaviyo to build a new popup')
    ).toBeVisible()
  })
})
