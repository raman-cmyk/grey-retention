import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const actions = vi.hoisted(() => ({
  addOffer: vi.fn(),
  removeOffer: vi.fn(),
  saveOfferPlan: vi.fn()
}))
vi.mock('./plan-actions', () => actions)

import { OffersForm } from './offers-form'
import type { OffersView } from './page'

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const view = (over: Partial<OffersView> = {}): OffersView => ({
  currency: 'USD',
  maxDiscountPercent: 15,
  capPercent: 15,
  limitRevision: 2,
  codes: [
    { id: id(1), code: 'WELCOME15', percent: 15, expiresAt: null, ended: false }
  ],
  offers: [
    { id: id(3), kind: 'gift', label: 'Free sample', code: null, cost: 3 }
  ],
  plan: {
    maxCost: 8,
    neverDiscount: ['gift_cards'],
    newVisitor: { kind: 'offer', id: id(3) },
    groups: [],
    revision: 4
  },
  suggestions: [],
  live: [],
  ...over
})
const sent = () =>
  Object.fromEntries(actions.saveOfferPlan.mock.lastCall![1] as FormData)
const gets = (who: string) =>
  screen.getByRole('combobox', { name: `${who} gets` })
const confirm = async (name = 'Confirm offers') => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  actions.saveOfferPlan.mockResolvedValue({})
  actions.addOffer.mockResolvedValue({})
  actions.removeOffer.mockResolvedValue({ message: 'Removed.' })
})
afterEach(cleanup)

describe('OffersForm (POP-OFFER-202)', () => {
  it('sends the limits, the choice and both revisions', async () => {
    render(<OffersForm view={view()} from="setup" />)
    expect(gets('New visitor')).toHaveValue(`offer:${id(3)}`)
    expect(gets('About to leave')).toHaveDisplayValue('Same as new visitors')
    fireEvent.change(gets('New visitor'), {
      target: { value: `code:${id(1)}` }
    })
    fireEvent.change(gets('Big cart'), { target: { value: `offer:${id(3)}` } })
    fireEvent.change(screen.getByLabelText('Cart of at least'), {
      target: { value: '80' }
    })
    await confirm()
    expect(sent()).toEqual({
      from: 'setup',
      limitRevision: '2',
      revision: '4',
      percent: '15',
      maxCost: '8',
      visitor: `code:${id(1)}`,
      leaving: '',
      big_cart: `offer:${id(3)}`,
      over: '80',
      bought: '',
      never: 'gift_cards'
    })
  })

  it('closes what goes above the limit as it is typed, also when it was chosen', async () => {
    render(<OffersForm view={view()} from="brand" />)
    fireEvent.change(screen.getByLabelText('Cost per order'), {
      target: { value: '2' }
    })
    expect(screen.getByText('Above your $2 limit')).toBeVisible()
    expect(gets('New visitor')).toHaveDisplayValue('Choose an offer')
    expect(
      within(gets('New visitor')).getByRole('option', { name: /Free sample/ })
    ).toBeDisabled()
    await confirm()
    expect(sent()).not.toHaveProperty('visitor', `offer:${id(3)}`)
  })

  it('asks before a live popup would be turned off, and again after a change', async () => {
    actions.saveOfferPlan.mockResolvedValue({
      confirm: 'Your live popup “A” gives 15% off, which is above this limit.'
    })
    render(<OffersForm view={view()} from="brand" />)
    await confirm()
    expect(sent()).not.toHaveProperty('confirmed')
    expect(screen.getByRole('alert')).toHaveTextContent('Your live popup “A”')
    await confirm('Save anyway')
    expect(sent()).toHaveProperty('confirmed', 'yes')
    fireEvent.change(screen.getByLabelText('Percent off'), {
      target: { value: '12' }
    })
    await confirm()
    expect(sent()).not.toHaveProperty('confirmed')
  })

  it('adds an offer and chooses it', async () => {
    const { rerender } = render(
      <OffersForm view={view({ offers: [], plan: null })} from="setup" />
    )
    fireEvent.change(screen.getByLabelText('Cost per order'), {
      target: { value: '8' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add an offer' }))
    const add = within(screen.getByRole('form', { name: 'Add an offer' }))
    fireEvent.click(add.getByRole('radio', { name: 'Free gift' }))
    fireEvent.change(add.getByLabelText('What shoppers see'), {
      target: { value: 'Free sample' }
    })
    actions.addOffer.mockResolvedValueOnce({
      fields: { cost: 'Enter what one costs you. 0 is fine.' }
    })
    await act(async () => {
      fireEvent.click(add.getByRole('button', { name: 'Add' }))
    })
    expect(add.getByLabelText('Costs you per order')).toHaveFocus()
    actions.addOffer.mockResolvedValueOnce({
      added: { code: null, label: 'Free sample' }
    })
    await act(async () => {
      fireEvent.click(add.getByRole('button', { name: 'Add' }))
    })
    rerender(<OffersForm view={view({ plan: null })} from="setup" />)
    expect(screen.queryByRole('form', { name: 'Add an offer' })).toBeNull()
    expect(gets('New visitor')).toHaveDisplayValue('Free sample')
  })

  it('opens an offer found in the store ready to add, and says why one stays', async () => {
    actions.removeOffer.mockResolvedValue({
      error: 'Your live popup “A” gives this. Give it another offer first.'
    })
    render(
      <OffersForm
        view={view({
          suggestions: [
            {
              key: 's',
              type: 'percent',
              label: '10% off',
              percent: 10,
              code: 'HELLO10'
            }
          ]
        })}
        from="brand"
      />
    )
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Remove 15% off (WELCOME15)' })
      )
    })
    expect(actions.removeOffer).toHaveBeenCalledWith('code', id(1))
    expect(screen.getByRole('alert')).toHaveTextContent('gives this')
    fireEvent.click(screen.getByRole('button', { name: 'Add 10% off' }))
    const add = within(screen.getByRole('form', { name: 'Add an offer' }))
    expect(add.getByRole('textbox', { name: 'Percent off' })).toHaveValue('10')
    expect(add.getByLabelText('Code')).toHaveValue('HELLO10')
  })
})
