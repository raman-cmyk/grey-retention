import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('./setup-client', () => ({ setupCall: mocks.call }))
import { HolidayOffer, holidaySeed, type OfferChoice } from './holiday-offer'
import { typedBrief } from './setup-contract'

const changed = vi.fn()
function Question() {
  const [value, setValue] = useState<OfferChoice | null>(null)
  return (
    <HolidayOffer
      holiday="New Year’s Eve"
      date="2026-12-31"
      value={value}
      onChange={(choice) => {
        changed(choice)
        setValue(choice)
      }}
    />
  )
}
const offers = (...list: unknown[]) =>
  mocks.call.mockResolvedValue({ options: { offers: list } })
beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

it('asks about the holiday and saves No offer without reading any code', () => {
  render(<Question />)
  expect(
    screen.getByRole('group', {
      name: 'Are you planning a special offer for New Year’s Eve?'
    })
  ).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'No offer' }))
  expect(changed).toHaveBeenLastCalledWith({
    offerCode: null,
    referenceOffer: 'none'
  })
  expect(mocks.call).not.toHaveBeenCalled()
})
it('offers only the codes that still work on the holiday', async () => {
  offers(
    { code: 'NYE15', percent: 15, expiresAt: null },
    { code: 'WARM10', percent: 10, expiresAt: '2027-01-05T00:00:00Z' },
    { code: 'XMAS20', percent: 20, expiresAt: '2026-12-26T00:00:00Z' }
  )
  render(<Question />)
  fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
  const select = await screen.findByRole('combobox', { name: 'Discount code' })
  expect(select).not.toHaveTextContent('XMAS20')
  fireEvent.change(select, { target: { value: 'NYE15' } })
  expect(changed).toHaveBeenLastCalledWith({
    offerCode: 'NYE15',
    referenceOffer: undefined
  })
})
it('picks the only code, and says where to add one when there is none', async () => {
  offers({ code: 'NYE15', percent: 15 })
  render(<Question />)
  fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
  expect(await screen.findByRole('combobox')).toHaveValue('NYE15')
  cleanup()
  offers()
  render(<Question />)
  fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
  expect(
    await screen.findByRole('link', { name: 'Add a code' })
  ).toHaveAttribute('href', '/brand/offers')
})
it('says so when the codes cannot be read', async () => {
  mocks.call.mockRejectedValue(new Error('down'))
  render(<Question />)
  fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'could not be read'
  )
})

it('keeps No offer when the codes arrive after it', async () => {
  let answer!: (value: unknown) => void
  mocks.call.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  render(<Question />)
  fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
  fireEvent.click(screen.getByRole('button', { name: 'No offer' }))
  await act(async () =>
    answer({ options: { offers: [{ code: 'NYE15', percent: 15 }] } })
  )
  expect(changed).toHaveBeenLastCalledWith({
    offerCode: null,
    referenceOffer: 'none'
  })
  expect(screen.getByRole('button', { name: 'No offer' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
})

it('shows the chosen code again when he comes back to the designs', async () => {
  offers({ code: 'NYE15', percent: 15 }, { code: 'WARM10', percent: 10 })
  render(
    <HolidayOffer
      holiday="New Year’s Eve"
      date="2026-12-31"
      value={{ offerCode: 'WARM10' }}
      onChange={changed}
    />
  )
  expect(await screen.findByRole('combobox')).toHaveValue('WARM10')
  expect(changed).not.toHaveBeenCalled()
})

it('does not take the brief GROS wrote for a holiday as the owner’s reason to buy (ANGLE-008)', () => {
  const seed = holidaySeed('Christmas', '2026-12-25', '2026-12-01')
  const input = { mode: 'steal' as const, prefill: seed.prefill }
  expect(seed.brief).toContain('Our Christmas email for December 25')
  expect(typedBrief(input, seed.brief!)).toBe('')
  // Once the owner changes it, it is theirs.
  expect(typedBrief(input, 'One pan replaces five pots')).toBe(
    'One pan replaces five pots'
  )
})
