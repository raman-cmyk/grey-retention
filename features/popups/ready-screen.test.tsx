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
  turnOn: vi.fn(),
  make: vi.fn(),
  photo: vi.fn(),
  shapes: vi.fn()
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh, push: vi.fn() })
}))
vi.mock('./actions', () => ({
  goLivePopup: mocks.goLive,
  setBrandPopupStatus: mocks.status,
  checkInstall: mocks.install,
  turnOnWelcomeEmail: mocks.turnOn,
  makeWelcomeEmail: mocks.make,
  choosePopupPhoto: mocks.photo,
  reportPhotoShapes: mocks.shapes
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
  isOwner: true,
  photo: {
    current: null,
    checked: false,
    alternatives: [],
    visionReady: true,
    probe: []
  },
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

/** Both hidden fit frames report that every step fits (the runtime's own check). */
async function passFit() {
  vi.useFakeTimers()
  for (const frame of screen.getAllByTitle(
    /^Fit check \(/
  ) as HTMLIFrameElement[])
    for (const data of [
      { type: 'ready' },
      { type: 'fit', step: 'game', ok: true }
    ])
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            data: { gros: 'popup', v: 1, ...data },
            source: frame.contentWindow
          })
        )
      })
  act(() => {
    vi.advanceTimersByTime(1600)
  })
  vi.useRealTimers()
}

describe('Ready to go live (POP-AUTO-101)', () => {
  it('lists what GROS set up, one Go live button and the self-optimizing promise', async () => {
    render(<ReadyScreen view={view()} />)
    // Go live waits for the measured fit.
    expect(screen.getByRole('button', { name: 'Go live' })).toBeDisabled()
    expect(screen.getByText(/Checking that it fits/)).toBeVisible()
    await passFit()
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
      .mockResolvedValueOnce({
        replace: {
          ids: ['00000000-0000-4000-8000-0000000000aa'],
          names: ['Spring popup']
        }
      })
      .mockResolvedValueOnce({
        live: true,
        message: 'Live. Your previous popup is paused.'
      })
    render(<ReadyScreen view={view()} />)
    await passFit()
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }))
    const dialog = await screen.findByRole('dialog', {
      name: 'Replace your current popup?'
    })
    expect(dialog).toHaveTextContent('“Spring popup” is live on your store now')
    expect(mocks.goLive).toHaveBeenLastCalledWith({
      id: '00000000-0000-4000-8000-000000000010',
      expected: 2,
      fit: 'ok'
    })
    fireEvent.click(
      await within(dialog).findByRole('button', { name: 'Replace and go live' })
    )
    await waitFor(() =>
      expect(mocks.goLive).toHaveBeenLastCalledWith({
        id: '00000000-0000-4000-8000-000000000010',
        expected: 2,
        fit: 'ok',
        replace: ['00000000-0000-4000-8000-0000000000aa']
      })
    )
    expect(
      await screen.findByText('Live. Your previous popup is paused.')
    ).toBeVisible()
    expect(mocks.refresh).toHaveBeenCalled()
  })

  it('asks the owner to pick a list when GROS cannot make one, then goes live with it', async () => {
    mocks.goLive
      .mockResolvedValueOnce({
        error:
          'Klaviyo changes are switched off. Choose one of your Klaviyo lists for the sign-ups instead.',
        pickList: [
          { id: 'LstVip', name: 'VIP early access', optIn: 'single' },
          { id: 'LstAll', name: 'Everyone', optIn: 'single' }
        ]
      })
      .mockResolvedValueOnce({ live: true, message: 'Live.' })
    render(<ReadyScreen view={view()} />)
    await passFit()
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }))
    const pick = await screen.findByRole('combobox', { name: 'Sign-ups go to' })
    fireEvent.change(pick, { target: { value: 'LstAll' } })
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }))
    await waitFor(() =>
      expect(mocks.goLive).toHaveBeenLastCalledWith(
        expect.objectContaining({ listId: 'LstAll' })
      )
    )
  })

  it('a live popup offers Pause, and Update only when there are changes', async () => {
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
    await passFit()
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

  const welcomeLine = (action: 'turn_on_welcome' | 'make_welcome') => ({
    id: 'welcome' as const,
    label: 'Welcome email',
    value: 'Until then, the popup shows the code on screen.',
    state: 'note' as const,
    action
  })

  it('turns the draft welcome email on with the owner’s one click', async () => {
    mocks.turnOn.mockResolvedValue({ message: 'Your welcome email is on.' })
    render(
      <ReadyScreen view={view({ items: [welcomeLine('turn_on_welcome')] })} />
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Turn on the welcome email' })
    )
    expect(await screen.findByText('Your welcome email is on.')).toBeVisible()
    expect(mocks.turnOn).toHaveBeenCalledWith(view().popup.id)
    // Beside Turn on: who gets it.
    expect(
      screen.getByText(/goes to everyone added to this list in Klaviyo/)
    ).toBeVisible()
  })

  it('shows Turn on only to the owner; an admin is told the owner turns it on', () => {
    render(
      <ReadyScreen
        view={view({ isOwner: false, items: [welcomeLine('turn_on_welcome')] })}
      />
    )
    expect(
      screen.queryByRole('button', { name: 'Turn on the welcome email' })
    ).toBeNull()
    expect(screen.getByText('The workspace owner turns it on.')).toBeVisible()
  })

  it('makes the welcome email on the Ready screen, before Go live', async () => {
    mocks.make.mockResolvedValue({
      message:
        'Your welcome email is in Klaviyo as a draft. Turn it on when you are ready.'
    })
    render(
      <ReadyScreen view={view({ items: [welcomeLine('make_welcome')] })} />
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Make the welcome email' })
    )
    expect(
      await screen.findByText(
        'Your welcome email is in Klaviyo as a draft. Turn it on when you are ready.'
      )
    ).toBeVisible()
    expect(mocks.make).toHaveBeenCalledWith(view().popup.id)
    expect(mocks.refresh).toHaveBeenCalled()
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

describe('Change photo (POP-IMG-101)', () => {
  const a = 'https://cdn.example.com/a.jpg'
  const b = 'https://cdn.example.com/b.jpg'
  it('shows the photo now and switches to another with one tap', async () => {
    mocks.photo.mockResolvedValue({ message: 'Photo changed.' })
    render(
      <ReadyScreen
        view={view({
          photo: {
            current: a,
            checked: false,
            alternatives: [{ url: b, checked: true }],
            visionReady: true,
            probe: []
          }
        })}
      />
    )
    expect(
      screen.getByText(/shown whole until GROS has checked it for words/)
    ).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Use photo 1' }))
    expect(await screen.findByText('Photo changed.')).toBeVisible()
    expect(mocks.photo).toHaveBeenCalledWith({
      id: view().popup.id,
      expected: view().popup.revision,
      url: b
    })
    expect(mocks.refresh).toHaveBeenCalled()
  })

  it('takes a pasted image link, and is not shown to staff', async () => {
    mocks.photo.mockResolvedValue({ message: 'Photo changed.' })
    const { unmount } = render(<ReadyScreen view={view()} />)
    fireEvent.change(screen.getByLabelText('Or paste an image link'), {
      target: { value: 'https://images.example.com/x.jpg' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Use this link' }))
    await screen.findByText('Photo changed.')
    expect(mocks.photo).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://images.example.com/x.jpg' })
    )
    unmount()
    render(<ReadyScreen view={view({ canEdit: false })} />)
    expect(screen.queryByRole('heading', { name: 'Change photo' })).toBeNull()
  })
})

describe('photos without AI (POP-IMG-102)', () => {
  it('says plainly when no vision model checks photos', () => {
    render(
      <ReadyScreen
        view={view({
          photo: {
            current: 'https://cdn.example.com/a.jpg',
            checked: false,
            alternatives: [],
            visionReady: false,
            probe: []
          }
        })}
      />
    )
    expect(
      screen.getByText(/Photos are checked by AI once it’s connected/)
    ).toBeVisible()
  })

  it('says when only the practice check runs (no AI connected)', () => {
    render(
      <ReadyScreen
        view={view({
          photo: {
            current: 'https://cdn.example.com/a.jpg',
            checked: false,
            alternatives: [],
            visionReady: false,
            visionPractice: true,
            probe: []
          }
        })}
      />
    )
    expect(
      screen.getByText(/Only a practice check runs here: no AI is connected/)
    ).toBeVisible()
  })

  it('measures unknown pictures in the browser and reports icons (an SVG at once)', async () => {
    mocks.shapes.mockResolvedValue({ message: 'Saved.' })
    render(
      <ReadyScreen
        view={view({
          photo: {
            current: null,
            checked: false,
            alternatives: [],
            visionReady: true,
            probe: ['https://cdn.example.com/box.svg']
          }
        })}
      />
    )
    await vi.waitFor(() =>
      expect(mocks.shapes).toHaveBeenCalledWith([
        { url: 'https://cdn.example.com/box.svg', shape: 'icon', reason: 'svg' }
      ])
    )
    await vi.waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
  })
})
