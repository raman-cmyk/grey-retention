import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('./actions', () => ({
  addOwnAngle: vi.fn(async () => ({ message: 'Added.' })),
  decideAngle: vi.fn(),
  saveAdsAnswer: vi.fn()
}))
vi.mock('@/features/brand-undo/actions', () => ({ undoBrandChange: vi.fn() }))
vi.mock('@/features/brand-profile/screen', () => ({ controlClass: '' }))

import userEvent from '@testing-library/user-event'
import { addOwnAngle } from './actions'
import type { AnglesView } from './page-model'
import { AnglesScreen } from './screen'

afterEach(cleanup)
const angle = {
  id: 'a1',
  words: 'One pan replaces five pots',
  kind: 'replaces' as const,
  niche: 'home cooks',
  state: 'suggested' as const,
  revision: 2,
  proof: '14 ads · $8,420 spent · 310 purchases · 2.9 ROAS',
  bySales: true,
  weight: 1
}
const view = (over: Partial<Extract<AnglesView, { state: 'ready' }>> = {}) =>
  ({
    state: 'ready',
    owner: true,
    tenantId: 't',
    angles: [angle],
    approved: 0,
    more: 0,
    emails: null,
    adsPrompt: 'Read my ads',
    ...over
  }) satisfies AnglesView

describe('the Angles page (ANGLE-001)', () => {
  it('shows each angle with one line of proof and three choices', () => {
    render(<AnglesScreen view={view()} />)
    expect(
      screen.getByRole('heading', { name: 'Approve your angles' })
    ).toBeTruthy()
    const item = screen.getByText(angle.words).closest('li')!
    expect(within(item).getByText(angle.proof)).toBeTruthy()
    expect(within(item).getByText('Only for home cooks')).toBeTruthy()
    for (const name of [`Approve: ${angle.words}`, `Not us: ${angle.words}`])
      expect(within(item).getByRole('button', { name })).toBeTruthy()
    expect(within(item).getByLabelText(`Edit: ${angle.words}`)).toBeTruthy()
  })

  it('opens Claude in a new tab with the prompt', () => {
    render(<AnglesScreen view={view()} />)
    const link = screen.getByRole('link', { name: 'Learn from my ads' })
    expect(link.getAttribute('href')).toBe(
      'https://claude.ai/new?q=Read+my+ads'
    )
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
  })

  it('adds his own angle in a form that is closed until he asks (UI-BRAND-12)', async () => {
    const user = userEvent.setup()
    render(<AnglesScreen view={view()} />)
    expect(screen.queryByLabelText('Why people buy')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Add your own' }))
    await user.type(screen.getByLabelText('Why people buy'), 'Made to last')
    await user.click(screen.getByRole('button', { name: 'Add angle' }))
    expect(vi.mocked(addOwnAngle).mock.calls[0]![1].get('words')).toBe(
      'Made to last'
    )
    expect(await screen.findByText('Added.')).toBeTruthy()
    expect(screen.queryByLabelText('Why people buy')).toBeNull()
  })

  it('offers Undo of his latest decision only', () => {
    const undo = {
      id: '4',
      part: 'angle' as const,
      target: 'a9',
      label: 'Made to last'
    }
    render(<AnglesScreen view={view({ undo })} />)
    expect(
      screen.getByRole('button', { name: 'Undo “Made to last”' })
    ).toBeTruthy()
    cleanup()
    render(<AnglesScreen view={view()} />)
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull()
  })

  it('lets staff read but not decide', () => {
    render(<AnglesScreen view={view({ owner: false, adsPrompt: null })} />)
    expect(screen.getByText(angle.words)).toBeTruthy()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryByRole('link', { name: 'Learn from my ads' })).toBeNull()
  })

  it('asks for the website first when none is saved', () => {
    render(<AnglesScreen view={view({ adsPrompt: null, angles: [] })} />)
    expect(screen.getByRole('link', { name: 'Add your website' })).toBeTruthy()
    expect(screen.getByText('No angles found yet.')).toBeTruthy()
  })
})
