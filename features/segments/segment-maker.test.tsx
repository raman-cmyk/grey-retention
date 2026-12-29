import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { useMadeSegments } from './segment-maker'
import { SegmentSelect } from './segment-select'

const ask = vi.fn()
let answers: { ok: boolean; body: unknown }[]
const proposal = {
  segment: {
    name: 'Repeat buyers',
    include: [{ kind: 'purchased', atLeast: 2, withinDays: null }],
    exclude: []
  },
  who: ['have ever placed at least 2 orders'],
  not: []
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

it('makes the segment in one press, chooses it and shows its rules', async () => {
  answers = [
    { ok: true, body: { proposal } },
    { ok: true, body: { made } },
    { ok: true, body: { people: 1240 } }
  ]
  render(<Who />)
  press('Describe a segment')
  type('people who bought twice')
  press('Make segment')
  await screen.findByText(/1,240 people/)
  expect(screen.getByText('have ever placed at least 2 orders')).toBeTruthy()
  expect(ask.mock.calls[1]![0]).toMatchObject({
    op: 'create',
    segment: proposal.segment
  })
  press('Done')
  expect((screen.getByLabelText('Who') as HTMLSelectElement).value).toBe('New')
})

it('tries again with the same rules, so it never makes two', async () => {
  answers = [
    { ok: true, body: { proposal } },
    { ok: false, body: { error: 'Klaviyo did not answer.' } },
    { ok: true, body: { made } },
    { ok: true, body: { people: 3 } }
  ]
  render(<Who />)
  press('Describe a segment')
  type('people who bought twice')
  press('Make segment')
  await screen.findByRole('alert')
  press('Make segment')
  await screen.findByText(/3 people/)
  expect(ask.mock.calls.map(([{ op }]) => op)).toEqual([
    'describe',
    'create',
    'create',
    'people'
  ])
})

it('makes nothing when he closes the window while GROS reads', async () => {
  answers = [{ ok: true, body: { proposal } }]
  render(<Who />)
  press('Describe a segment')
  type('people who bought twice')
  press('Make segment')
  press('Close segment')
  await new Promise((done) => setTimeout(done, 20))
  expect(ask).toHaveBeenCalledTimes(1)
})

it('keeps his words and says what went wrong', async () => {
  answers = [{ ok: false, body: { error: 'Birthdays are not known.' } }]
  render(<Who />)
  press('Describe a segment')
  type('birthday people')
  press('Make segment')
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Birthdays are not known.'
  )
  expect(
    (screen.getByLabelText('Describe the people') as HTMLTextAreaElement).value
  ).toBe('birthday people')
  expect((screen.getByLabelText('Who') as HTMLSelectElement).value).toBe('')
})
