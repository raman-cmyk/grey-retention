import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { useMadeSegments } from './segment-maker'
import { SegmentSelect } from './segment-select'

const ask = vi.fn()
let answers: { ok: boolean; body: unknown }[]
const proposal = {
  segment: {
    name: 'Repeat buyers · Engaged 90 days',
    include: [{ kind: 'purchased', atLeast: 2, withinDays: null }],
    exclude: []
  },
  who: ['have ever placed at least 2 orders'],
  not: [],
  added: 'opened or clicked an email in the last 90 days',
  order: {
    on: false,
    only: false,
    segment: {
      name: 'Repeat buyers · Order update',
      include: [{ kind: 'purchased', atLeast: 1, withinDays: 60 }],
      exclude: []
    }
  },
  leftOut: null
}
const made = { id: 'New', label: proposal.segment.name }
function Who() {
  const [who, setWho] = useState('')
  const { segments, add } = useMadeSegments([
    { id: 'Old', label: 'Engaged 90' }
  ])
  return (
    <SegmentSelect
      label="Who"
      segments={segments}
      value={who}
      empty="Choose"
      choose={setWho}
      onMade={add}
    />
  )
}
beforeEach(() => {
  ask.mockReset()
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    ask(JSON.parse(String(init.body)))
    const { ok, body } = answers.shift()!
    return { ok, json: async () => body }
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const type = (value: string) =>
  fireEvent.change(screen.getByLabelText('Describe the people'), {
    target: { value }
  })
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }))

it('describes, shows the rules, makes the segment and chooses it', async () => {
  answers = [
    { ok: true, body: { proposal } },
    { ok: true, body: { made } },
    { ok: true, body: { people: 1240 } }
  ]
  render(<Who />)
  press('Describe a segment')
  type('people who bought twice')
  press('Show the rules')
  await screen.findByText('have ever placed at least 2 orders')
  // He reads what GROS adds, and who that leaves out, before it is made.
  expect(
    screen.getByText(/Everyone else in this group is left out/)
  ).toBeTruthy()
  expect(ask).toHaveBeenCalledTimes(1)
  press('Make segment')
  await screen.findByText(/1,240 people/)
  expect(ask.mock.calls[1]![0]).toMatchObject({
    op: 'create',
    segment: proposal.segment
  })
  press('Done')
  expect((screen.getByLabelText('Who') as HTMLSelectElement).value).toBe('New')
})

it('makes the order segment when he says it is about their order', async () => {
  answers = [
    { ok: true, body: { proposal } },
    { ok: true, body: { made } },
    { ok: true, body: { people: 5 } }
  ]
  render(<Who />)
  press('Describe a segment')
  type('people who bought twice')
  press('Show the rules')
  fireEvent.click(await screen.findByLabelText(/news about their order/))
  expect(screen.getByText(/even if they never open/)).toBeTruthy()
  press('Make segment')
  await screen.findByText(/5 people/)
  expect(ask.mock.calls[1]![0]).toMatchObject({
    orderUpdate: true,
    segment: proposal.order.segment
  })
})

it('asks for the rules again when his words change', async () => {
  answers = [{ ok: true, body: { proposal } }]
  render(<Who />)
  press('Describe a segment')
  type('people who bought twice')
  press('Show the rules')
  await screen.findByRole('button', { name: 'Make segment' })
  type('people who bought three times')
  expect(screen.queryByRole('button', { name: 'Make segment' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Show the rules' })).toBeTruthy()
})

it('keeps his words and says what went wrong', async () => {
  answers = [{ ok: false, body: { error: 'Birthdays are not known.' } }]
  render(<Who />)
  press('Describe a segment')
  type('birthday people')
  press('Show the rules')
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Birthdays are not known.'
  )
  expect(
    (screen.getByLabelText('Describe the people') as HTMLTextAreaElement).value
  ).toBe('birthday people')
  expect((screen.getByLabelText('Who') as HTMLSelectElement).value).toBe('')
})
