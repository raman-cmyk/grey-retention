import {
  cleanup,
  render,
  screen,
  waitFor,
  within
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ check: vi.fn(), refresh: vi.fn() }))
vi.mock('./actions', () => ({ checkNeedsNow: m.check }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: m.refresh }),
  usePathname: () => '/brand#needs'
}))
vi.mock('@/components/gros/notices-button', () => ({
  NoticesButton: () => null
}))
import { needsOf } from '@/tests/fixtures/needs'
import { needKeys, type NeedFacts } from './registry'
import { NeedsContent, NeedsHomeCard } from './screen'

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

const show = (
  facts: Partial<NeedFacts> = {},
  role: 'owner' | 'admin' | 'staff' = 'owner'
) => render(<NeedsContent needs={needsOf(facts)} role={role} />)
const card = (name: string) => screen.getByRole('region', { name })

describe('What GROS needs (ONB-203)', () => {
  it('counts what is ready and puts what waits for the owner first', () => {
    show({
      logo: { onLight: true, onDark: false, reading: false },
      storeLine: { installed: false, lastSeenAt: null, popupId: 'pop1' }
    })
    expect(card('Ready now')).toHaveTextContent('13 of 15 ready')
    expect(card('Ready now')).toHaveTextContent('EmailsReady')
    expect(card('Ready now')).toHaveTextContent('Popups1 thing left')
    expect(card('Ready now')).toHaveTextContent('Claude designsOn')
    const left = within(card('Left for you')).getAllByRole('listitem')
    expect(left).toHaveLength(2)
    expect(left[0]).toHaveTextContent('Popups can’t show without it')
    expect(
      within(left[0]!).getByRole('link', {
        name: 'Add it: GROS line on the store'
      })
    ).toHaveAttribute('href', '/popups/pop1/ready?line=1')
    expect(left[1]).toHaveTextContent('Logo, light and dark')
  })

  it('lists all 15 once: what is left with its backup, the rest below', () => {
    show({
      storeLine: { installed: false, lastSeenAt: null, popupId: 'pop1' },
      photos: { clean: 0, waiting: 2, failed: 0 },
      rivals: { following: 0 }
    })
    expect(screen.getAllByRole('img')).toHaveLength(needKeys.length)
    expect(screen.getAllByRole('img', { name: 'Ready' })).toHaveLength(12)
    const left = within(card('Left for you'))
    expect(left.getAllByRole('listitem').map((l) => l.textContent)).toEqual([
      expect.stringContaining('Until then: popups wait'),
      expect.stringMatching(/^Rivals/)
    ])
    const rest = within(card('Taken care of'))
    expect(rest.getAllByRole('listitem')).toHaveLength(13)
    expect(rest.getByRole('img', { name: 'Checking' })).toBeInTheDocument()
    // A ready one can still be changed.
    expect(rest.getByRole('link', { name: 'Brand colors' })).toHaveAttribute(
      'href',
      '/brand/look#colors'
    )
  })

  it('says in one line that nothing is left', () => {
    show()
    expect(card('Ready now')).toHaveTextContent('15 of 15 ready')
    expect(card('Left for you')).toHaveTextContent('Nothing left for you')
    expect(within(card('Left for you')).queryByRole('link')).toBeNull()
  })

  it('never calls a need it could not read missing, or everything done', () => {
    show({ claude: null })
    expect(card('Left for you')).toHaveTextContent(
      'GROS could not check everything just now'
    )
    expect(card('Ready now')).toHaveTextContent('Claude designsChecking')
  })

  it('shows an error when nothing could be read', () => {
    render(<NeedsContent needs={null} role="owner" />)
    expect(screen.getByRole('alert')).toHaveTextContent(
      'GROS could not look just now'
    )
    expect(screen.queryByText(/of 15/)).toBeNull()
  })

  it('says Claude designs are off while Claude is not connected', () => {
    show({ claude: { state: 'none' } })
    expect(card('Ready now')).toHaveTextContent('Claude designsOff')
  })

  it('checks now: busy while it looks, then the new answer', async () => {
    let done!: (v: unknown) => void
    m.check.mockReturnValue(new Promise((r) => (done = r)))
    show()
    const button = screen.getByRole('button', { name: 'Check now' })
    await userEvent.click(button)
    expect(button).toBeDisabled()
    done({ ok: true, message: 'Checked. 1 needs you.' })
    await waitFor(() => expect(m.refresh).toHaveBeenCalledOnce())
    expect(await screen.findByText('Checked. 1 needs you.')).toBeVisible()
  })

  it.each([
    [{ ok: false, error: 'Wait a minute, then check again' }, /Wait a minute/],
    [new Error('offline'), /could not check just now/]
  ])('says why a check did not run', async (answer, words) => {
    if (answer instanceof Error) m.check.mockRejectedValue(answer)
    else m.check.mockResolvedValue(answer)
    show()
    await userEvent.click(screen.getByRole('button', { name: 'Check now' }))
    expect(await screen.findByText(words)).toBeVisible()
    expect(m.refresh).not.toHaveBeenCalled()
  })

  it('a teammate only looks: no Check now, no fix buttons', () => {
    show({ claude: { state: 'none' } }, 'staff')
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull()
    expect(within(card('Left for you')).queryByRole('link')).toBeNull()
    expect(within(card('Taken care of')).queryByRole('link')).toBeNull()
    expect(card('Left for you')).toHaveTextContent(
      'The workspace owner can fix this'
    )
  })

  it('an admin fixes what is not the owner’s alone', () => {
    show({ claude: { state: 'none' }, rivals: { following: 0 } }, 'admin')
    expect(screen.getByRole('button', { name: 'Check now' })).toBeVisible()
    const links = within(card('Left for you')).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/inspiration'])
    expect(card('Left for you')).toHaveTextContent(
      'The workspace owner can fix the rest'
    )
  })

  it('leaves out of the owner’s list what nothing in GROS can change', () => {
    show({
      customers: { ready: false, source: null, reading: false },
      products: { showable: 2, withPhoto: 2, stockKnown: 0, reading: false }
    })
    expect(card('Left for you')).toHaveTextContent('Nothing left for you')
    expect(within(card('Left for you')).queryByRole('link')).toBeNull()
    // Never hidden: each still shows below, as missing.
    expect(
      within(card('Taken care of')).getAllByRole('img', { name: 'Missing' })
    ).toHaveLength(2)
  })
})

describe('NeedsHomeCard (UI-BRAND-7)', () => {
  it('shows at most six things that wait for this person, linked to Brand', () => {
    render(
      <NeedsHomeCard
        needs={needsOf({
          storeLine: { installed: false, lastSeenAt: null, popupId: 'pop1' }
        })}
        role="owner"
      />
    )
    const needs = card('What GROS needs')
    expect(
      within(needs).getByRole('link', { name: /of 15 ready$/ })
    ).toHaveAttribute('href', '/brand#needs')
    expect(within(needs).getAllByRole('listitem')).toHaveLength(1)
    expect(needs).toHaveTextContent('Until then: popups wait')
  })

  it('stays off Home when nothing waits for this person', () => {
    for (const role of ['owner', 'staff'] as const) {
      render(<NeedsHomeCard needs={needsOf({})} role={role} />)
      expect(
        screen.queryByRole('region', { name: 'What GROS needs' })
      ).toBeNull()
      cleanup()
    }
    // A teammate never gets the owner's buttons.
    render(
      <NeedsHomeCard
        needs={needsOf({
          storeLine: { installed: false, lastSeenAt: null, popupId: 'pop1' }
        })}
        role="staff"
      />
    )
    expect(screen.queryByRole('region', { name: 'What GROS needs' })).toBeNull()
  })
})
