import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { installDialogPolyfill } from '@/tests/helpers/dialog-polyfill'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() })
}))
vi.mock('server-only', () => ({}))
vi.mock('./agent-action', () => ({ askAssistant: vi.fn() }))
vi.mock('./actions', () => ({ grosAction: vi.fn() }))

import { besideItem } from './beside'
import { Conversation } from './conversation'
import type { AskView } from './read-model'

beforeAll(installDialogPolyfill)
afterEach(cleanup)

const chat = '00000000-0000-4000-8000-00000000000a'
const answer = (extra: object = {}) =>
  JSON.stringify({
    format: 'gros-answer-v1',
    source: 'Test',
    blocks: [{ type: 'text', text: 'Here it is.' }],
    ...extra
  })
const draft = (title: string) =>
  answer({
    draft: { title, subject: 'Hello', preview: 'Hi', body: `${title} body` }
  })
const view = (bodies: string[]): Extract<AskView, { kind: 'ready' }> => ({
  kind: 'ready',
  owner: true,
  chats: [],
  missing: false,
  campaigns: [],
  references: [],
  open: {
    id: chat,
    title: 'Linen',
    shared: false,
    mine: true,
    earlier: null,
    paged: false,
    proposals: [],
    messages: bodies.map((body, i) => ({
      id: `m${i}`,
      fromGros: true,
      byYou: false,
      body
    }))
  }
})
const ask = (bodies: string[]) => (
  <Conversation view={view(bodies)} assistant="GROS" proposals={null} />
)
const work = () => screen.queryByRole('region', { name: 'Your work' })

describe('CHAT-ROOM-001 the big thing left of Ask GROS', () => {
  it('names only an email, a plan or saved work', () => {
    expect(besideItem('m', 'Just words')).toBeNull()
    expect(besideItem('m', answer())).toBeNull()
    expect(besideItem('m', draft('A'))).toMatchObject({ kind: 'draft' })
    expect(
      besideItem(
        'm',
        answer({
          draft: { title: 'A', subject: 'B', preview: 'C', body: 'D' },
          artifacts: [{ id: chat, kind: 'email', title: 'Saved one' }]
        })
      )
    ).toMatchObject({ kind: 'saved', title: 'Saved one' })
  })

  it('leaves a chat of words alone', () => {
    render(ask([answer()]))
    expect(work()).toBeNull()
  })

  it('opens the newest, an older one on a press, and closes', async () => {
    const user = userEvent.setup()
    const { rerender } = render(ask([draft('First'), draft('Second')]))
    expect(within(work()!).getByText('Second body')).toBeTruthy()
    // Never twice: the chat keeps one line.
    expect(screen.getAllByText('Second body')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: /First/ }))
    expect(within(work()!).getByText('First body')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(work()).toBeNull()
    // What he asked for next opens by itself again.
    rerender(ask([draft('First'), draft('Second'), draft('Third')]))
    expect(within(work()!).getByText('Third body')).toBeTruthy()
  })

  it('keeps what he typed when the left side closes', async () => {
    const user = userEvent.setup()
    render(ask([draft('First')]))
    await user.type(screen.getByLabelText('Your question'), 'Make it warmer')
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.getByLabelText('Your question')).toHaveProperty(
      'value',
      'Make it warmer'
    )
  })
})
