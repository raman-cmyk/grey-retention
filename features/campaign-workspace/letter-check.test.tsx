import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setupFixture } from '@/tests/fixtures/campaign-setup'
const call = vi.hoisted(() => vi.fn())
vi.mock('./setup-client', () => ({ setupCall: call }))
import { LetterCheck } from './letter-check'
import type { SetupInput } from './setup-contract'

const letter = {
  subject: 'Your order is running late',
  preheader: '',
  greeting: 'Hi there,',
  body: ['We are sorry. [Reply](1) if you need us.'],
  signoff: 'Warmly,',
  signature: 'The team',
  offer: { code: 'SORRY10', percent: 10 },
  links: [{ url: 'https://shop.example' }]
}
const start: SetupInput = {
  ...setupFixture,
  mode: 'single',
  channel: 'email_text',
  brief: 'Orders are late.',
  productIds: [],
  messageOnly: true,
  audience: 'late',
  reference: null
}
const create = vi.fn()
type Rewrite = { id: string; ask: string } | null
function Check({
  input: first = start,
  rewrite: asked = null
}: {
  input?: SetupInput
  rewrite?: Rewrite
}) {
  const [input, setInput] = useState(first)
  // As the screen does: a change is taken once, by its id.
  const [taken, setTaken] = useState<string[]>([])
  const rewrite = asked && !taken.includes(asked.id) ? asked : null
  return (
    <LetterCheck
      input={input}
      options={{
        timezone: 'UTC',
        audiences: [{ id: 'late', label: 'Late orders' }],
        offers: [{ code: 'SORRY10', percent: 10 }]
      }}
      today="2026-12-29"
      held={false}
      rewrite={rewrite}
      onRewrite={(id) => setTaken((now) => [...now, id])}
      change={(patch) => setInput((i) => ({ ...i, ...patch }))}
      onMade={vi.fn()}
      toDesigns={vi.fn()}
      create={create}
    />
  )
}
const button = () => screen.getByRole('button', { name: 'Create this email' })
beforeEach(() => {
  vi.clearAllMocks()
  call.mockReset()
  call.mockResolvedValue({ letter })
})
afterEach(cleanup)
describe('the written text email in the chat (GROS-ASK-003)', () => {
  it('writes it by itself, once, and creates only when he says so', async () => {
    render(<Check />)
    expect(screen.getByRole('status')).toHaveTextContent('Writing your email')
    expect(button()).toBeDisabled()
    const paper = await screen.findByRole('article', { name: 'Your email' })
    expect(paper).toHaveTextContent('Your order is running late')
    expect(paper).toHaveTextContent('Reply if you need us.')
    expect(paper).toHaveTextContent('Use the code SORRY10 for 10% off.')
    fireEvent.change(screen.getByLabelText('Date'), {
      target: { value: '2027-02-02' }
    })
    expect(call).toHaveBeenCalledOnce()
    expect(create).not.toHaveBeenCalled()
    fireEvent.click(button())
    expect(create).toHaveBeenCalledOnce()
  })
  it('changes the letter he reads when he asks for it', async () => {
    const view = render(<Check />)
    await screen.findByRole('article')
    call.mockResolvedValue({ letter: { ...letter, subject: 'So sorry' } })
    view.rerender(<Check rewrite={{ id: 'one', ask: 'Warmer' }} />)
    expect(await screen.findByText('So sorry')).toBeVisible()
    expect(call.mock.lastCall![0]).toMatchObject({
      op: 'letter',
      change: { ask: 'Warmer', previous: letter }
    })
    expect(call.mock.lastCall![0].input).not.toHaveProperty('letter')
    expect(call).toHaveBeenCalledTimes(2)
  })
  it('writes once when React mounts it twice', async () => {
    render(
      <StrictMode>
        <Check />
      </StrictMode>
    )
    expect(await screen.findByRole('article')).toBeVisible()
    expect(screen.queryByRole('status')).toBeNull()
    expect(call).toHaveBeenCalledOnce()
  })
  it('keeps a change he asks for while it is still writing, one after the other', async () => {
    let first: (x: unknown) => void = () => {}
    call.mockReturnValueOnce(new Promise((done) => (first = done)))
    const view = render(<Check />)
    view.rerender(<Check rewrite={{ id: 'one', ask: 'Shorter' }} />)
    expect(call).toHaveBeenCalledOnce()
    expect(button()).toBeDisabled()
    call.mockResolvedValue({ letter: { ...letter, subject: 'Short' } })
    await act(async () => first({ letter }))
    expect(await screen.findByText('Short')).toBeVisible()
    expect(call).toHaveBeenCalledTimes(2)
    expect(call.mock.lastCall![0]).toMatchObject({
      change: { ask: 'Shorter', previous: letter }
    })
    expect(button()).toBeEnabled()
  })
  it('keeps the email he read when a change fails, and never creates without one', async () => {
    call.mockRejectedValue(new Error('GROS could not write it just now.'))
    render(<Check />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not write it'
    )
    expect(button()).toBeDisabled()
    call.mockResolvedValue({ letter })
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    )
    expect(await screen.findByRole('article')).toBeVisible()
    expect(button()).toBeEnabled()
  })
  it('waits for who gets it', () => {
    render(<Check input={{ ...start, audience: '' }} />)
    expect(screen.getByText(/Choose who gets it, then/)).toBeVisible()
    expect(call).not.toHaveBeenCalled()
  })
})
