import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const m = vi.hoisted(() => ({ ask: vi.fn(), push: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: m.push }),
  usePathname: () => '/inspiration/use'
}))
vi.mock('@/features/gros/agent-action', () => ({ askAssistant: m.ask }))
vi.mock('@/components/gros/nav', () => ({
  AppPage: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  )
}))
vi.mock('@/components/gros/navigation-link', () => ({
  NavigationLink: ({
    children,
    href
  }: {
    children: React.ReactNode
    href: string
  }) => <a href={href}>{children}</a>
}))
import { ReferenceReplicaScreen } from './start-screen'
const reference = {
  id: '00000000-0000-4000-8000-000000000001',
  subject: 'Chosen design',
  html: '<p>Reference</p>'
}
beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)
describe('start a reference replica', () => {
  it('starts directly from the chosen email without requiring a plan', async () => {
    m.ask.mockResolvedValue({ chat: 'saved-chat', turn: 'saved-turn' })
    render(<ReferenceReplicaScreen reference={reference} owner />)
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Promote our new shirt' }
    })
    fireEvent.click(
      screen.getByRole('button', { name: 'Replicate for my brand' })
    )
    await waitFor(() =>
      expect(m.push).toHaveBeenCalledWith('/gros?chat=saved-chat')
    )
    expect(m.ask).toHaveBeenCalledWith(
      expect.objectContaining({
        chat: null,
        question: expect.stringContaining(reference.id)
      })
    )
    expect(m.ask.mock.calls[0]![0].question).toContain('Promote our new shirt')
    expect(
      screen.queryByRole('button', { name: 'Plan next 15 days' })
    ).toBeNull()
    expect(screen.getByTitle('Reference email')).toHaveAttribute('sandbox', '')
  })
  it('keeps the brief and same request key after a failed submission', async () => {
    m.ask.mockResolvedValue({ error: 'Saved request unavailable' })
    render(<ReferenceReplicaScreen reference={reference} owner />)
    const button = screen.getByRole('button', {
      name: 'Replicate for my brand'
    })
    fireEvent.click(button)
    await screen.findByText('Saved request unavailable')
    fireEvent.click(button)
    await waitFor(() => expect(m.ask).toHaveBeenCalledTimes(2))
    expect(m.ask.mock.calls[0]![0].request).toBe(
      m.ask.mock.calls[1]![0].request
    )
  })
  it('does not expose a build action for a missing reference or allow staff to start one', () => {
    const { rerender } = render(
      <ReferenceReplicaScreen reference={null} owner />
    )
    expect(
      screen.getByRole('heading', { name: 'This email is gone' })
    ).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
    rerender(<ReferenceReplicaScreen reference={reference} owner={false} />)
    expect(
      screen.getByRole('button', { name: 'Replicate for my brand' })
    ).toBeDisabled()
  })
})
