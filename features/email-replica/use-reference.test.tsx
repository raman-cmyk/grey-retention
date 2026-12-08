import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
const m = vi.hoisted(() => ({ ask: vi.fn(), push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: m.push }) }))
vi.mock('@/features/gros/agent-action', () => ({ askAssistant: m.ask }))
vi.mock('@/components/gros/navigation-link', () => ({
  NavigationLink: (props: ComponentProps<'a'>) => <a {...props} />
}))
import { UseReferenceDesign } from './use-reference'
const id = '00000000-0000-4000-8000-000000000001'
beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)
describe('Competitors Use this design', () => {
  it('starts the selected reference build on the first click and opens its saved conversation', async () => {
    m.ask.mockResolvedValue({ chat: 'saved-chat', turn: 'turn' })
    render(<UseReferenceDesign id={id} href="/inspiration/use" />)
    expect(m.ask).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('link', { name: 'Use this design' }))
    await waitFor(() =>
      expect(m.push).toHaveBeenCalledWith('/gros?chat=saved-chat')
    )
    expect(m.ask).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        question: expect.stringContaining(`library email ${id}`),
        chat: null,
        campaign: null,
        request: expect.any(String)
      })
    )
  })
  it('preserves normal open-in-new-tab behavior without starting a build', () => {
    render(<UseReferenceDesign id={id} href="/inspiration/use" />)
    fireEvent.click(screen.getByRole('link'), { ctrlKey: true })
    expect(m.ask).not.toHaveBeenCalled()
  })
  it('reuses the same request key after a failed click', async () => {
    m.ask.mockResolvedValue({ error: 'Please retry' })
    render(<UseReferenceDesign id={id} href="/inspiration/use" />)
    fireEvent.click(screen.getByRole('link'))
    await screen.findByRole('alert')
    await waitFor(() =>
      expect(screen.getByRole('link')).toHaveAttribute('aria-busy', 'false')
    )
    fireEvent.click(screen.getByRole('link'))
    await waitFor(() => expect(m.ask).toHaveBeenCalledTimes(2))
    expect(m.ask.mock.calls[0]![0].request).toBe(
      m.ask.mock.calls[1]![0].request
    )
  })
})
