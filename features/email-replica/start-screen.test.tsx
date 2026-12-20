import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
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
afterEach(cleanup)
describe('direct-reference fallback', () => {
  it('shows the selected design and links to Campaigns Check', () => {
    render(<ReferenceReplicaScreen reference={reference} owner />)
    expect(
      screen.getByRole('link', { name: 'Use this design' })
    ).toHaveAttribute('href', `/plan?mode=single&reference=${reference.id}`)
    expect(screen.getByTitle('Reference email')).toHaveAttribute('sandbox', '')
    expect(screen.queryByText(/Ask GROS/)).toBeNull()
  })
  it('retains the inaccessible-reference message and owner-only creation', () => {
    const { rerender } = render(
      <ReferenceReplicaScreen reference={null} owner />
    )
    expect(
      screen.getByRole('heading', { name: 'This email is gone' })
    ).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Use this design' })).toBeNull()
    rerender(<ReferenceReplicaScreen reference={reference} owner={false} />)
    expect(screen.queryByRole('link', { name: 'Use this design' })).toBeNull()
  })
})
