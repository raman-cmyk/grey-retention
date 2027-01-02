// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { WinningIdeas } from '@/features/winning-ideas/contract'
import { WinningIdeasChoice } from './winning-ideas'

afterEach(cleanup)
const idea = (id: string, title: string | null): WinningIdeas['ideas'][0] => ({
  id,
  from: {
    title: 'Santa hid the code',
    date: '2026-12-10',
    orders: 90,
    revenue: 3600,
    revenuePerRecipient: 0.7,
    clickRate: 0.03,
    currency: 'USD'
  },
  element: 'Hidden discount to find',
  angle: 'A game',
  layout: null,
  structure: null,
  cta: null,
  audience: null,
  needs: 'offer',
  idea: title
    ? { title, how: 'Readers hunt', event: null, product: null, needs: 'offer' }
    : null
})
const show = (read: WinningIdeas | null) => {
  const pick = vi.fn()
  const again = vi.fn()
  render(
    <WinningIdeasChoice
      monthName="February"
      read={read}
      again={again}
      picked={[]}
      pick={pick}
    />
  )
  return { pick, again }
}

it('shows the new idea first and the old email only as its source', () => {
  const { pick } = show({
    state: 'ready',
    ideas: [idea('a', 'Valentine’s offer hunt'), idea('b', null)]
  })
  const boxes = screen.getAllByRole('checkbox')
  expect(boxes).toHaveLength(1)
  expect(boxes[0]).toHaveAccessibleName(
    'Valentine’s offer hunt, Readers hunt, From “Santa hid the code” · 90 orders · $3,600 · Needs an offer'
  )
  fireEvent.click(boxes[0]!)
  expect(pick).toHaveBeenCalledWith('a', true)
})
it('never falls back to the old email', () => {
  show({ state: 'ready', ideas: [idea('b', null)] })
  expect(screen.getByRole('status')).toHaveTextContent(
    'No past email fits February yet.'
  )
  expect(screen.queryByText(/Santa/)).toBeNull()
})
it('says when it could not be read, and tries again', () => {
  const { again } = show({ state: 'unavailable', why: 'failed', ideas: [] })
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(again).toHaveBeenCalled()
})
