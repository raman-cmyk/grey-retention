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
  usePathname: () => '/brand/needs'
}))
vi.mock('@/components/gros/notices-button', () => ({
  NoticesButton: () => null
}))
import { needsOf } from '@/tests/fixtures/needs'
import { needKeys, type NeedFacts } from './registry'
import { NeedsScreen } from './screen'

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

const show = (facts: Partial<NeedFacts> = {}, canFix = true) =>
  render(<NeedsScreen needs={needsOf(facts)} canFix={canFix} />)
const card = (name: string) => screen.getByRole('region', { name })

describe('What GROS needs (ONB-203)', () => {
  it('counts what is ready and puts what waits for the owner first', () => {
    show({
      logo: { onLight: true, onDark: false, reading: false },
      storeLine: { installed: false, lastSeenAt: null }
    })
    expect(card('Ready now')).toHaveTextContent('14 of 16 ready')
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
    ).toHaveAttribute('href', '/popups')
    expect(left[1]).toHaveTextContent('Logo, light and dark')
  })

  it('lists all 16 in their groups, each with its state in words and its backup', () => {
    const { container } = show({
      storeLine: { installed: false, lastSeenAt: null },
      photos: { clean: 0, waiting: 2, failed: 0 },
      rivals: { following: 0 }
    })
    expect(container.querySelectorAll('details')).toHaveLength(needKeys.length)
    expect(screen.getAllByRole('img', { name: 'Ready' })).toHaveLength(13)
    expect(within(card('Store')).getByText('Needs you')).toBeInTheDocument()
    expect(within(card('Brand')).getByText('Checking')).toBeInTheDocument()
    expect(
      within(card('Understanding')).getByText('Stand-in')
    ).toBeInTheDocument()
    expect(card('Store')).toHaveTextContent('Without it: popups wait')
  })

  it('says in one line that nothing is left', () => {
    show()
    expect(card('Ready now')).toHaveTextContent('16 of 16 ready')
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
    render(<NeedsScreen needs={null} canFix />)
    expect(screen.getByRole('alert')).toHaveTextContent(
      'GROS could not look just now'
    )
    expect(screen.queryByText(/of 16/)).toBeNull()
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
    done({ ok: true })
    await waitFor(() => expect(m.refresh).toHaveBeenCalledOnce())
    expect(await screen.findByText('Checked just now')).toBeVisible()
  })

  it.each([
    [
      { ok: false, message: 'Wait a minute, then check again' },
      /Wait a minute/
    ],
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
    show({ claude: { state: 'none' } }, false)
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull()
    expect(within(card('Left for you')).queryByRole('link')).toBeNull()
    expect(card('Left for you')).toHaveTextContent(
      'The workspace owner can fix this'
    )
  })
})
