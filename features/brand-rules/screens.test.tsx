import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  remove: vi.fn(),
  answer: vi.fn()
}))
vi.mock('./actions', () => ({
  saveRule: mocks.save,
  removeRule: mocks.remove,
  answerRuleOffer: mocks.answer
}))
import { RuleOfferCard } from './offer-card'
import { RulePanels } from './panels'

const rule = {
  id: 'r1',
  kind: 'dont' as const,
  rule: 'Never say “cheap”',
  words: ['cheap'],
  revision: 3
}
beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('Brand, Do’s and don’ts', () => {
  it('shows the rules with every form closed', () => {
    render(<RulePanels rules={[rule]} owner />)
    const dont = within(screen.getByRole('region', { name: 'Don’t' }))
    expect(dont.getByText('Never say “cheap”')).toBeVisible()
    expect(dont.getByText('Blocked: “cheap”')).toBeVisible()
    expect(screen.queryByRole('textbox')).toBeNull()
  })
  it('adds a rule, says it is saved and closes the form', async () => {
    mocks.save.mockResolvedValue({ message: 'Saved.' })
    render(<RulePanels rules={[]} owner />)
    await userEvent.click(screen.getByRole('button', { name: 'Add a do' }))
    await userEvent.type(screen.getByLabelText('Always'), 'Thank the reader')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Saved.')).toBeVisible()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(Object.fromEntries(mocks.save.mock.calls[0]![1])).toMatchObject({
      kind: 'do',
      text: 'Thank the reader'
    })
  })
  it('keeps his words when the save is refused', async () => {
    mocks.save.mockResolvedValue({ error: 'Try again.' })
    render(<RulePanels rules={[rule]} owner />)
    await userEvent.click(screen.getByRole('button', { name: /^Edit/ }))
    await userEvent.type(screen.getByLabelText('Never'), ' again')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Try again.')).toBeVisible()
    expect(screen.getByLabelText('Never')).toHaveValue(
      'Never say “cheap” again'
    )
  })
  it('has no buttons for the team', () => {
    render(<RulePanels rules={[rule]} owner={false} />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('a rule offered in a chat', () => {
  const offer = (id: string) => ({
    id,
    kind: 'dont' as const,
    rule: 'Never say “cheap”.',
    words: ['cheap'],
    said: 'never say cheap'
  })
  it('is saved only by his yes, and stays answered', async () => {
    mocks.answer.mockResolvedValue({})
    const { unmount } = render(<RuleOfferCard offer={offer('a')} />)
    expect(mocks.answer).not.toHaveBeenCalled()
    await userEvent.click(
      screen.getByRole('button', { name: 'Save as a rule' })
    )
    expect(await screen.findByText(/Saved in/)).toBeVisible()
    expect(mocks.answer).toHaveBeenCalledWith(offer('a'), true)
    unmount()
    render(<RuleOfferCard offer={offer('a')} />)
    expect(screen.queryByRole('button')).toBeNull()
  })
  it('takes “Only this time”, and asks again after a failure', async () => {
    mocks.answer.mockResolvedValueOnce({ error: 'Try again.' })
    mocks.answer.mockResolvedValueOnce({})
    render(<RuleOfferCard offer={offer('b')} />)
    const no = screen.getByRole('button', { name: 'Only this time' })
    await userEvent.click(no)
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again.')
    await userEvent.click(no)
    expect(await screen.findByText('Only this time.')).toBeVisible()
    expect(mocks.answer).toHaveBeenLastCalledWith(offer('b'), false)
  })
})
