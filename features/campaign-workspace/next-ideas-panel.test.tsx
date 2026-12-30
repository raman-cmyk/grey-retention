import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextIdea } from './next-ideas'
import { NextIdeasPanel } from './next-ideas-panel'
import type { NextIdeas } from './next-ideas-read'
import { noAnswers } from './send-brief'

const idea: NextIdea = {
  key: 'date:1',
  kind: 'date',
  title: 'Valentine’s Day',
  why: 'Nothing on your calendar mentions it.',
  date: '2027-02-02',
  audience: 'Engaged 90 days',
  people: 12000,
  offer: { code: 'TEN', percent: 10 },
  money: {
    words: 'About $2,400',
    from: '3 similar emails made $0.20 per person'
  },
  answers: noAnswers,
  products: []
}
const second: NextIdea = {
  ...idea,
  key: 'angle:1',
  title: 'Small batches',
  date: '2027-02-05',
  offer: null,
  people: null,
  money: null
}
const ready: NextIdeas = {
  state: 'ready',
  ideas: [idea, second],
  problem: null,
  stale: false,
  refreshing: false
}
const call = vi.fn()
const create = vi.fn()
const answer = (body: object, ok = true) =>
  call.mockResolvedValueOnce({ ok, json: async () => body })
const sent = () =>
  call.mock.calls.map((c) => JSON.parse((c[1] as { body: string }).body))
const show = async (owner = true) => {
  render(<NextIdeasPanel owner={owner} create={create} close={vi.fn()} />)
  await act(async () => vi.advanceTimersByTimeAsync(0))
}
beforeEach(() => {
  vi.useFakeTimers()
  call.mockReset()
  create.mockReset()
  vi.stubGlobal('fetch', call)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('what to send next', () => {
  it('shows one idea at a time and creates the one shown', async () => {
    answer(ready)
    await show()
    const first = screen.getByRole('region', { name: 'Valentine’s Day' })
    expect(first).toHaveTextContent('Feb 2 Tuesday')
    expect(first).toHaveTextContent('12,000 people')
    expect(first).toHaveTextContent('10% offCode TEN')
    expect(first).toHaveTextContent('About $2,400')
    fireEvent.click(screen.getByRole('button', { name: /Small batches/ }))
    const next = screen.getByRole('region', { name: 'Small batches' })
    expect(next).toHaveTextContent('No offer')
    expect(within(next).queryByText('Money')).toBeNull()
    fireEvent.click(within(next).getByRole('button', { name: 'Create email' }))
    expect(create).toHaveBeenCalledWith(second)
  })

  it('updates old customer numbers by itself, only for the owner', async () => {
    answer({ ...ready, stale: true })
    answer({ ...ready, stale: true, refreshing: true })
    answer(ready)
    await show()
    expect(sent()).toEqual([{ refresh: false }, { refresh: true }])
    // The ideas are there meanwhile.
    expect(screen.getByRole('button', { name: 'Create email' })).toBeEnabled()
    await act(async () => vi.advanceTimersByTimeAsync(20_000))
    expect(call).toHaveBeenCalledTimes(3)
    cleanup()
    call.mockReset()
    answer({ ...ready, stale: true })
    await show(false)
    expect(call).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Create email' })).toBeNull()
  })

  it('says what is wrong and reads again', async () => {
    answer({ error: 'Not now.' }, false)
    await show()
    expect(screen.getByRole('alert')).toHaveTextContent('Not now.')
    answer(ready)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await act(async () => vi.advanceTimersByTimeAsync(0))
    expect(
      screen.getByRole('region', { name: 'Valentine’s Day' })
    ).toBeVisible()
  })

  it('asks for Klaviyo, and says when there is nothing to add', async () => {
    answer({ ...ready, ideas: [], state: 'connect' })
    await show()
    expect(screen.getByRole('link', { name: 'Connect Klaviyo' })).toBeVisible()
    cleanup()
    answer({ ...ready, ideas: [] })
    await show()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Your calendar has it covered.'
    )
    cleanup()
    // GROS-SMART-011: free days he is closed on are no full calendar.
    answer({ ...ready, ideas: [], closed: true })
    await show()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Nothing new to suggest on the days you are open.'
    )
  })
})
