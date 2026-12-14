import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from '@testing-library/react'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  goLive: vi.fn(),
  status: vi.fn(),
  refresh: vi.fn(),
  install: vi.fn(),
  turnOn: vi.fn()
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh, push: vi.fn() })
}))
vi.mock('./actions', () => ({
  goLivePopup: mocks.goLive,
  setBrandPopupStatus: mocks.status,
  checkInstall: mocks.install,
  turnOnWelcomeEmail: mocks.turnOn
}))
import { FitCheck, ReadyScreen, optimizingWords } from './ready-screen'
import type { ReadyView } from './ready-model'

const view = (extra: Partial<ReadyView> = {}): ReadyView => ({
  popup: {
    id: '00000000-0000-4000-8000-000000000010',
    name: 'Sample Store · Card game · Dec 2026',
    status: 'draft',
    revision: 2,
    publishedRevision: null
  },
  document: '<!doctype html><p>popup</p>',
  steps: ['teaser', 'game', 'signup', 'success'],
  teaser: {
    label: 'Get 20% off',
    primary: '#2f5d46',
    onPrimary: '#ffffff',
    position: 'bottom_left',
    shape: 'pill'
  },
  code: null,
  items: [
    { id: 'offer', label: 'Offer', value: '20% off (WELCOME20)', state: 'ok' },
    { id: 'list', label: 'Sign-ups go to', value: 'Newsletter', state: 'ok' },
    {
      id: 'fits',
      label: 'Fits desktop and phone',
      value: 'Checking…',
      state: 'checking'
    }
  ],
  otherLive: null,
  alerts: [],
  optimizing: { testing: null, lift: null, history: [] },
  install: {
    snippet:
      '<script async src="https://app.example.com/api/popups/v1/embed" data-gros-store="gs_0123456789abcdef0123456789abcdef"></script>',
    steps: ['In Shopify, open Online Store → Themes.'],
    message: 'Hi, please add this one line…',
    seenAt: null,
    origin: null
  },
  canEdit: true,
  ...extra
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  )
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Ready to go live (POP-AUTO-101)', () => {
  it('lists what GROS set up, one Go live button and the self-optimizing promise', () => {
    render(<ReadyScreen view={view()} />)
    expect(
      screen.getByRole('heading', { name: 'Ready to go live' })
    ).toBeVisible()
    const list = screen.getByRole('list', { name: 'What GROS set up' })
    expect(within(list).getByText('20% off (WELCOME20)')).toBeVisible()
    expect(within(list).getByText('Newsletter')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Go live' })).toBeEnabled()
    expect(screen.getByText(optimizingWords)).toBeVisible()
    expect(optimizingWords).toMatch(/never change without you/)
    expect(
      screen.getByRole('link', { name: 'Change something' })
    ).toHaveAttribute('href', '/popups/00000000-0000-4000-8000-000000000010')
    // No technical words for owners.
    expect(document.body.textContent).not.toMatch(
      /form blocks|onsite script|storefront embed/i
    )
  })

  it('shows one clear fix beside anything not ready, and waits for it', () => {
    render(
      <ReadyScreen
        view={view({
          items: [
            {
              id: 'offer',
              label: 'Offer',
              value:
                'This popup shows a discount. Add a discount code within your max discount.',
              state: 'fix',
              fix: { label: 'Add a discount code', href: '/settings' }
            }
          ]
        })}
      />
    )
    expect(
      screen.getByRole('link', { name: 'Add a discount code' })
    ).toHaveAttribute('href', '/settings')
    expect(screen.getByRole('button', { name: 'Go live' })).toBeDisabled()
  })

  it('goes live, and asks "Replace your current popup?" when another one is live', async () => {
    mocks.goLive
      .mockResolvedValueOnce({ replace: { name: 'Spring popup' } })
      .mockResolvedValueOnce({
        live: true,
        message: 'Live. Your previous popup is paused.'
      })
    render(<ReadyScreen view={view()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }))
    const dialog = await screen.findByRole('dialog', {
      name: 'Replace your current popup?'
    })
    expect(dialog).toHaveTextContent('“Spring popup” is live on your store now')
    expect(mocks.goLive).toHaveBeenLastCalledWith({
      id: '00000000-0000-4000-8000-000000000010',
      expected: 2
    })
    fireEvent.click(
      await within(dialog).findByRole('button', { name: 'Replace and go live' })
    )
    await waitFor(() =>
      expect(mocks.goLive).toHaveBeenLastCalledWith({
        id: '00000000-0000-4000-8000-000000000010',
        expected: 2,
        replace: true
      })
    )
    expect(
      await screen.findByText('Live. Your previous popup is paused.')
    ).toBeVisible()
    expect(mocks.refresh).toHaveBeenCalled()
  })

  it('a live popup offers Pause, and Update only when there are changes', () => {
    render(
      <ReadyScreen
        view={view({
          popup: { ...view().popup, status: 'published', publishedRevision: 2 }
        })}
      />
    )
    expect(
      screen.getByRole('heading', { name: 'Live · add one line to your store' })
    ).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Go live' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled()
    cleanup()
    render(
      <ReadyScreen
        view={view({
          popup: {
            ...view().popup,
            status: 'published',
            revision: 3,
            publishedRevision: 2
          }
        })}
      />
    )
    expect(
      screen.getByRole('button', { name: 'Update live popup' })
    ).toBeEnabled()
  })

  it('staff see the screen but no actions', () => {
    render(<ReadyScreen view={view({ canEdit: false })} />)
    expect(screen.queryByRole('button', { name: 'Go live' })).toBeNull()
    expect(screen.getByText('View only')).toBeVisible()
  })

  it('lets the owner pause the preview and pick a step', () => {
    render(<ReadyScreen view={view()} />)
    const steps = screen.getByRole('group', { name: 'Visitor steps' })
    fireEvent.click(within(steps).getByRole('button', { name: 'Sign-up' }))
    expect(
      within(steps).getByRole('button', { name: 'Sign-up' })
    ).toHaveAttribute('aria-pressed', 'true')
    expect(
      screen.getByRole('button', { name: 'Play the preview' })
    ).toBeVisible()
  })
})

describe('install and the welcome email (POP-AUTO-102)', () => {
  const liveView = (seenAt: string | null = null) =>
    view({
      popup: { ...view().popup, status: 'published', publishedRevision: 2 },
      install: {
        ...view().install,
        seenAt,
        origin: seenAt ? 'https://shop.example.com' : null
      }
    })

  it('asks for one line, with copy buttons and steps, then waits for the store', async () => {
    vi.useFakeTimers()
    mocks.install
      .mockResolvedValueOnce({ seen: false })
      .mockResolvedValueOnce({ seen: true, origin: 'https://shop.example.com' })
    render(<ReadyScreen view={liveView()} />)
    const install = screen.getByRole('region', {
      name: 'Add this one line to your store'
    })
    expect(install).toHaveTextContent('data-gros-store="gs_')
    expect(
      within(install).getByRole('button', { name: 'Copy the line' })
    ).toBeVisible()
    expect(
      within(install).getByRole('button', { name: 'Send these instructions' })
    ).toBeVisible()
    expect(install).toHaveTextContent('In Shopify, open Online Store')
    expect(screen.getByText('Waiting for your store…')).toBeVisible()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(screen.getByText('Waiting for your store…')).toBeVisible()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(mocks.install).toHaveBeenCalledWith(view().popup.id)
    expect(screen.getByText(/Live on shop\.example\.com/)).toBeVisible()
    expect(mocks.refresh).toHaveBeenCalled()
  })

  it('shows Live ✓ and no line once the store has loaded it', () => {
    render(<ReadyScreen view={liveView('2026-12-15T10:00:00Z')} />)
    expect(
      screen.getByRole('heading', { name: 'Live on your store' })
    ).toBeVisible()
    expect(
      screen.queryByRole('region', { name: 'Add this one line to your store' })
    ).toBeNull()
  })

  it('turns the draft welcome email on with the owner’s one click', async () => {
    mocks.turnOn.mockResolvedValue({ message: 'Your welcome email is on.' })
    render(
      <ReadyScreen
        view={view({
          items: [
            {
              id: 'welcome',
              label: 'Welcome email sends the code',
              value:
                'Created as a draft in Klaviyo. Visitors get their code once it is on.',
              state: 'note',
              action: 'turn_on_welcome'
            }
          ]
        })}
      />
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Turn on the welcome email' })
    )
    expect(await screen.findByText('Your welcome email is on.')).toBeVisible()
    expect(mocks.turnOn).toHaveBeenCalledWith(view().popup.id)
  })
})

describe('how GROS is improving it (POP-AUTO-103)', () => {
  it('shows the test now, the lift since launch and the history', () => {
    render(
      <ReadyScreen
        view={view({
          popup: { ...view().popup, status: 'published', publishedRevision: 2 },
          optimizing: {
            testing: 'Testing now: Photo, 40% done',
            lift: '+18% since launch',
            history: [
              {
                status: 'won',
                summary: 'Headline: “Flip 3 cards” instead of “Pick 3 cards”',
                lift: 0.18,
                reason: '',
                endedAt: '2026-12-14T00:00:00Z'
              },
              {
                status: 'lost',
                summary: 'Button: “Send it” instead of “Claim my reward”',
                lift: -0.05,
                reason: '',
                endedAt: '2026-12-10T00:00:00Z'
              }
            ]
          }
        })}
      />
    )
    const section = screen.getByRole('region', {
      name: 'How GROS is improving it'
    })
    expect(section).toHaveTextContent('+18% since launch')
    expect(section).toHaveTextContent('Testing now: Photo, 40% done')
    expect(section).toHaveTextContent(
      'Kept · Headline: “Flip 3 cards” instead of “Pick 3 cards” (+18% sign-ups)'
    )
    expect(section).toHaveTextContent('Your version did better.')
  })
  it('says nothing before the first test', () => {
    render(<ReadyScreen view={view()} />)
    expect(
      screen.queryByRole('region', { name: 'How GROS is improving it' })
    ).toBeNull()
  })
})

describe('what needs the owner now (POP-AUTO-104)', () => {
  it('shows open alerts above the checklist', () => {
    render(
      <ReadyScreen
        view={view({
          popup: { ...view().popup, status: 'paused', publishedRevision: 2 },
          alerts: [
            {
              kind: 'offer_ended',
              message:
                'GROS paused “Spring”: its code WELCOME20 is no longer active or is above your max discount. Add an active code, then go live again.'
            }
          ]
        })}
      />
    )
    const section = screen.getByRole('region', { name: 'Needs your attention' })
    expect(section).toHaveTextContent('WELCOME20 is no longer active')
    expect(screen.getByRole('heading', { name: 'Paused' })).toBeVisible()
  })
})

describe('Fits desktop and phone', () => {
  const frameEvent = (frame: HTMLIFrameElement, data: object) =>
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { gros: 'popup', v: 1, ...data },
          source: frame.contentWindow
        })
      )
    })

  it('walks every step at 1440×900 and 375×667 and reports ok only when all fit', () => {
    vi.useFakeTimers()
    const results: unknown[] = []
    render(<FitCheck view={view()} onResult={(r) => results.push(r)} />)
    const [desktop, phone] = screen.getAllByTitle(/^Fit check \(/, {
      exact: false
    }) as HTMLIFrameElement[]
    expect(desktop!.style.width).toBe('1440px')
    expect(phone!.style.height).toBe('667px')
    const posted = vi.spyOn(desktop!.contentWindow!, 'postMessage')
    frameEvent(desktop!, { type: 'ready' })
    expect(
      posted.mock.calls.map((c) => (c[0] as { step: string }).step)
    ).toEqual(['game', 'signup', 'success'])
    frameEvent(phone!, { type: 'ready' })
    frameEvent(desktop!, { type: 'fit', step: 'game', ok: true })
    frameEvent(phone!, { type: 'fit', step: 'game', ok: true })
    frameEvent(phone!, { type: 'fit', step: 'signup', ok: false })
    expect(results).toEqual([])
    act(() => {
      vi.advanceTimersByTime(1600)
    })
    expect(results.at(-1)).toEqual({ failed: ['phone'] })
    frameEvent(phone!, { type: 'fit', step: 'signup', ok: true })
    expect(results.at(-1)).toBe('ok')
  })

  it('stays "checking" (never blocking) when a size never reports', () => {
    vi.useFakeTimers()
    const results: unknown[] = []
    render(<FitCheck view={view()} onResult={(r) => results.push(r)} />)
    const [desktop] = screen.getAllByTitle(/^Fit check \(/, {
      exact: false
    }) as HTMLIFrameElement[]
    frameEvent(desktop!, { type: 'ready' })
    frameEvent(desktop!, { type: 'fit', step: 'game', ok: true })
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(results).toEqual([])
  })
})
