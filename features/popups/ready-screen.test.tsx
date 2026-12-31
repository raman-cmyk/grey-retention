import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  goLive: vi.fn(),
  refresh: vi.fn(),
  install: vi.fn(),
  turnOn: vi.fn(),
  audience: vi.fn(),
  status: vi.fn(),
  make: vi.fn(),
  pages: vi.fn(),
  forms: vi.fn(),
  line: vi.fn()
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh, push: vi.fn() })
}))
vi.mock('./actions', () => ({
  goLivePopup: mocks.goLive,
  checkInstall: mocks.install,
  turnOnWelcomeEmail: mocks.turnOn,
  makeWelcomeEmail: mocks.make,
  setPopupAudience: mocks.audience,
  setBrandPopupStatus: mocks.status
}))
vi.mock('./store-check-actions', () => ({
  checkStorePages: mocks.pages,
  checkKlaviyoPopups: mocks.forms,
  readyLine: mocks.line
}))
import { editorLink } from './editor-link'
import { FitCheck, fitWaitMs } from './fit-check'
import { ReadyScreen } from './ready-screen'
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
  audience: { devices: 'all' },
  others: [],
  otherDocument: null,
  host: 'shop.example.com',
  listName: 'Newsletter',
  alerts: [],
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
  ...extra
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.pages.mockResolvedValue({ line: 'found', pages: 3, tools: [] })
  mocks.forms.mockResolvedValue({ read: true, forms: [] })
  mocks.install.mockResolvedValue({ seen: false, origin: null, at: null })
  mocks.line.mockResolvedValue({
    snippet: '<script async src="https://app.example.com/x"></script>',
    steps: ['In Shopify, open Online Store → Themes.'],
    forClaude: 'Please add one line to my Shopify store'
  })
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
// A working button keeps its words, so wait until it can be pressed again.
async function pressable(name: string) {
  await waitFor(() =>
    expect(screen.getByRole('button', { name })).toBeEnabled()
  )
  return screen.getByRole('button', { name })
}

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

const goLive = () => screen.getByRole('button', { name: 'Go live' })
const checks = () => screen.getByRole('list', { name: 'What GROS checks' })

describe('Check before going live (POP-UX-201)', () => {
  it('ticks each check when it is really done, then opens Go live', async () => {
    let answer!: (v: unknown) => void
    mocks.pages.mockReturnValue(new Promise((r) => (answer = r)))
    render(<ReadyScreen view={view()} />)
    expect(goLive()).toBeDisabled()
    expect(
      screen.getByRole('heading', { name: 'Checking your store' })
    ).toBeVisible()
    expect(checks()).toHaveTextContent('Looking for it in your store')
    await passFit()
    await act(async () => answer({ line: 'found', pages: 3, tools: [] }))
    expect(
      screen.getByRole('heading', { name: 'Ready to go live' })
    ).toBeVisible()
    expect(checks()).toHaveTextContent('It is in your store')
    expect(checks()).toHaveTextContent('Only this one')
    expect(checks()).toHaveTextContent('20% off (WELCOME20)')
    expect(goLive()).toBeEnabled()
  })

  it('never says all clear when it could not look', async () => {
    mocks.pages.mockResolvedValue({ line: 'unknown', pages: 0, tools: [] })
    mocks.forms.mockResolvedValue({ read: false, forms: [] })
    render(<ReadyScreen view={view()} />)
    await passFit()
    await waitFor(() =>
      expect(checks()).toHaveTextContent('GROS could not open your store')
    )
    expect(checks()).toHaveTextContent('GROS could not look for them')
    // Not the owner's to fix, so it never blocks.
    expect(goLive()).toBeEnabled()
  })

  it('turns off the old Klaviyo popup only with Go live, and can undo that', async () => {
    mocks.forms.mockResolvedValue({
      read: true,
      forms: [{ id: 'Form1', name: 'Old 10% popup' }]
    })
    mocks.goLive.mockResolvedValue({ live: true, installed: true })
    render(<ReadyScreen view={view()} />)
    await passFit()
    expect(
      await screen.findByRole('button', { name: 'Fix 1 to go live' })
    ).toBeEnabled()
    fireEvent.click(
      screen.getByRole('button', { name: 'Turn off Old 10% popup' })
    )
    expect(screen.getByText('Turns off when you go live')).toBeVisible()
    fireEvent.click(
      screen.getByRole('button', { name: 'Undo for Old 10% popup' })
    )
    expect(
      screen.getByRole('button', { name: 'Fix 1 to go live' })
    ).toBeEnabled()
    fireEvent.click(
      screen.getByRole('button', { name: 'Turn off Old 10% popup' })
    )
    fireEvent.click(goLive())
    await waitFor(() =>
      expect(mocks.goLive).toHaveBeenCalledWith(
        expect.objectContaining({ offForms: ['Form1'], fit: 'ok' })
      )
    )
    expect(
      await screen.findByRole('heading', {
        name: 'Your popup is on your store'
      })
    ).toBeVisible()
  })

  it('lets the owner keep both, and says a popup tool on the store is only a hint', async () => {
    mocks.forms.mockResolvedValue({
      read: true,
      forms: [{ id: 'Form1', name: 'Back in stock' }]
    })
    mocks.pages.mockResolvedValue({ line: 'found', pages: 1, tools: ['Privy'] })
    render(<ReadyScreen view={view()} />)
    await passFit()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Keep Back in stock on' })
    )
    expect(screen.getByText(/If it shows a popup/)).toBeVisible()
    fireEvent.click(
      screen.getByRole('button', { name: 'The Privy popup is off' })
    )
    expect(goLive()).toBeEnabled()
  })

  it('says each problem once: three Klaviyo popups are one thing to fix', async () => {
    mocks.forms.mockResolvedValue({
      read: true,
      forms: ['One', 'Two', 'Three'].map((name) => ({ id: name, name }))
    })
    mocks.goLive.mockResolvedValue({ live: true, installed: true })
    render(<ReadyScreen view={view()} />)
    await passFit()
    expect(
      await screen.findByRole('heading', { name: '1 thing to fix' })
    ).toBeVisible()
    expect(screen.getByText('3 other popups are on')).toBeVisible()
    expect(screen.getAllByText(/Two/)).toHaveLength(1)
    expect(checks()).not.toHaveTextContent('Other popups')
    fireEvent.click(screen.getByRole('button', { name: 'Keep Two on' }))
    fireEvent.click(screen.getByRole('button', { name: 'Turn all off' }))
    fireEvent.click(goLive())
    await waitFor(() =>
      expect(mocks.goLive).toHaveBeenCalledWith(
        expect.objectContaining({ offForms: ['One', 'Three'] })
      )
    )
  })

  it('lets the owner choose who sees it, saved at once, never nobody', async () => {
    mocks.audience.mockResolvedValue({ message: 'Saved', revision: 3 })
    mocks.goLive.mockResolvedValue({ live: true, installed: true })
    render(
      <ReadyScreen
        view={view({
          audience: { devices: 'all', hideFrom: ['returning', 'leaving'] }
        })}
      />
    )
    await passFit()
    const who = (name: RegExp) => screen.getByRole('checkbox', { name })
    expect(who(/New visitors/)).toBeChecked()
    expect(who(/Came back/)).not.toBeChecked()
    fireEvent.click(who(/Bought before/))
    await waitFor(() =>
      expect(mocks.audience).toHaveBeenCalledWith({
        id: view().popup.id,
        expected: 2,
        hideFrom: ['returning', 'bought', 'leaving']
      })
    )
    await waitFor(() => expect(who(/Came back/)).toBeEnabled())
    expect(who(/New visitors/)).toBeDisabled()
    // Go live uses the version that was just saved.
    fireEvent.click(goLive())
    await waitFor(() =>
      expect(mocks.goLive).toHaveBeenCalledWith(
        expect.objectContaining({ expected: 3 })
      )
    )
  })

  it('shows what is saved, not an old tick, once the server answers', async () => {
    mocks.audience.mockRejectedValue(new Error('lost'))
    const first = render(<ReadyScreen view={view()} />)
    await passFit()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Came back' }))
    await screen.findByText('That was not saved. Try again.')
    expect(mocks.refresh).toHaveBeenCalled()
    // It was saved after all: the refreshed page says so.
    first.rerender(
      <ReadyScreen
        view={view({
          popup: { ...view().popup, revision: 3 },
          audience: { devices: 'all', hideFrom: ['returning'] }
        })}
      />
    )
    expect(
      screen.getByRole('checkbox', { name: 'Came back' })
    ).not.toBeChecked()
  })

  it('puts the choice back when it could not be saved', async () => {
    mocks.audience.mockResolvedValue({ error: 'Not saved' })
    render(<ReadyScreen view={view()} />)
    await passFit()
    fireEvent.click(screen.getByRole('checkbox', { name: /Came back/ }))
    expect(await screen.findByText('Not saved')).toBeVisible()
    expect(screen.getByRole('checkbox', { name: /Came back/ })).toBeChecked()
  })

  it('“Fix 1” opens the fix itself, and never goes live', async () => {
    render(
      <ReadyScreen
        view={view({
          items: [
            {
              id: 'offer',
              label: 'Offer',
              value: 'This popup shows a discount.',
              state: 'fix',
              fix: {
                label: 'Choose the offer',
                href: editorLink('p1', { part: 'offer', field: 'offer' })
              }
            },
            ...view().items.slice(1)
          ]
        })}
      />
    )
    await passFit()
    const link = screen.getByRole('link', { name: 'Choose the offer' })
    expect(link).toHaveAttribute('href', '/popups/p1?part=offer&field=offer')
    const opened = vi.fn((event: Event) => event.preventDefault())
    link.addEventListener('click', opened)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Fix 1 to go live' })
    )
    expect(opened).toHaveBeenCalledOnce()
    expect(mocks.goLive).not.toHaveBeenCalled()
  })

  it('asks to swap the live popup first, then goes live with exactly that one', async () => {
    mocks.goLive.mockResolvedValue({ live: true, installed: true })
    render(
      <ReadyScreen
        view={view({ others: [{ id: 'old', name: 'Holiday gift' }] })}
      />
    )
    expect(
      screen.getByRole('heading', {
        name: 'Swap your live popup?'
      })
    ).toBeVisible()
    expect(screen.getByText('Turns off')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Use the new one' }))
    await passFit()
    fireEvent.click(await screen.findByRole('button', { name: 'Go live' }))
    await waitFor(() =>
      expect(mocks.goLive).toHaveBeenCalledWith(
        expect.objectContaining({ replace: ['old'] })
      )
    )
  })

  it('asks again when another popup went live in between', async () => {
    mocks.goLive.mockResolvedValue({
      replace: { ids: ['new'], names: ['Someone else’s'] }
    })
    render(<ReadyScreen view={view()} />)
    await passFit()
    fireEvent.click(await screen.findByRole('button', { name: 'Go live' }))
    expect(await screen.findByText('Someone else’s')).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Use the new one' })
    ).toBeEnabled()
  })

  it('asks the owner to pick a list when GROS cannot make one, then goes live with it', async () => {
    mocks.goLive
      .mockResolvedValueOnce({
        error: 'Choose one of your lists.',
        pickList: [{ id: 'L9', name: 'Newsletter', optIn: 'single' }]
      })
      .mockResolvedValueOnce({ live: true, installed: true })
    render(<ReadyScreen view={view()} />)
    await passFit()
    fireEvent.click(await screen.findByRole('button', { name: 'Go live' }))
    expect(await screen.findByLabelText('Sign-ups go to')).toHaveValue('L9')
    fireEvent.click(await pressable('Go live'))
    await waitFor(() =>
      expect(mocks.goLive).toHaveBeenLastCalledWith(
        expect.objectContaining({ listId: 'L9' })
      )
    )
  })

  it('names the page whose words do not fit, and opens it', async () => {
    render(<ReadyScreen view={view()} />)
    vi.useFakeTimers()
    for (const frame of screen.getAllByTitle(
      /^Fit check \(/
    ) as HTMLIFrameElement[])
      for (const data of [
        { type: 'ready' },
        { type: 'fit', step: 'signup', ok: !/phone/.test(frame.title) }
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
    expect(
      screen.getByText('The Email page does not fit on a phone')
    ).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Shorten the words' })
    ).toHaveAttribute(
      'href',
      `/popups/${view().popup.id}?part=words&page=signup`
    )
  })

  it('reads the page again when Go live is refused, and says why', async () => {
    mocks.goLive.mockResolvedValue({ error: 'This popup changed.' })
    render(<ReadyScreen view={view()} />)
    await passFit()
    fireEvent.click(await pressable('Go live'))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This popup changed.'
    )
    expect(mocks.refresh).toHaveBeenCalled()
  })

  it('says what going live does to a running offer test', () => {
    render(
      <ReadyScreen view={view({ offerTest: 'This ends your offer test' })} />
    )
    expect(screen.getByText('This ends your offer test')).toBeVisible()
  })

  it('an archived popup is restored from here, never sent live', async () => {
    mocks.status.mockResolvedValue({ message: 'Restored.' })
    render(
      <ReadyScreen
        view={view({ popup: { ...view().popup, status: 'archived' } })}
      />
    )
    expect(screen.queryByRole('button', { name: 'Go live' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await waitFor(() =>
      expect(mocks.status).toHaveBeenCalledWith(view().popup.id, 'restore')
    )
  })

  it('staff see the screen but start nothing', () => {
    render(<ReadyScreen view={view({ canEdit: false, isOwner: false })} />)
    expect(screen.getByText('View only')).toBeVisible()
    expect(mocks.pages).not.toHaveBeenCalled()
    expect(mocks.forms).not.toHaveBeenCalled()
  })

  it('says what is left in Klaviyo when the old popup did not turn off', async () => {
    mocks.goLive.mockResolvedValue({
      live: true,
      installed: true,
      warning: 'GROS could not turn off your old popup in Klaviyo.'
    })
    render(<ReadyScreen view={view()} />)
    await passFit()
    fireEvent.click(await screen.findByRole('button', { name: 'Go live' }))
    expect(
      await screen.findByText(/could not turn off your old popup/)
    ).toBeVisible()
  })
})

describe('One line in your store (POP-UX-201)', () => {
  it('comes up only when GROS opened the store and the line is not there', async () => {
    mocks.pages.mockResolvedValue({ line: 'missing', pages: 1, tools: [] })
    render(<ReadyScreen view={view()} />)
    await passFit()
    fireEvent.click(await screen.findByRole('button', { name: 'Add it' }))
    expect(
      screen.getByRole('heading', { name: 'One line in your store' })
    ).toBeVisible()
    expect(await screen.findByText(/app\.example\.com\/x/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Check my store' }))
    expect(await screen.findByText(/the line is not there yet/)).toBeVisible()
    mocks.pages.mockResolvedValue({ line: 'found', pages: 1, tools: [] })
    fireEvent.click(await pressable('Check my store'))
    expect(
      await screen.findByRole('heading', { name: 'Check before going live' })
    ).toBeVisible()
  })

  it('copies a ready request for the owner’s own Claude', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText: write } })
    render(
      <ReadyScreen
        view={view({ popup: { ...view().popup, status: 'published' } })}
      />
    )
    const ask = await screen.findByRole('button', {
      name: 'Copy the request'
    })
    await waitFor(() => expect(ask).toBeEnabled())
    fireEvent.click(ask)
    await screen.findByText('Copied')
    expect(write).toHaveBeenCalledWith(
      'Please add one line to my Shopify store'
    )
  })

  it('a live popup already on the store says so', () => {
    render(
      <ReadyScreen
        view={view({
          popup: { ...view().popup, status: 'published', publishedRevision: 2 },
          install: { ...view().install, seenAt: '2026-12-26T00:00:00Z' }
        })}
      />
    )
    expect(
      screen.getByRole('heading', { name: 'Your popup is on your store' })
    ).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'See it on my store' })
    ).toHaveAttribute('href', 'https://shop.example.com')
  })
})

describe('What is missing, in the registry’s words (ONB-203)', () => {
  const old = '2026-01-01T00:00:00Z'
  const live = { others: [{ id: 'old', name: 'Holiday gift' }] }
  const install = { ...view().install, seenAt: old, lastSeenAt: old }

  it('leads to connecting Klaviyo, and still waits for it', async () => {
    render(
      <ReadyScreen
        view={view({
          items: [
            {
              id: 'list',
              label: 'Klaviyo',
              value: 'Not connected',
              state: 'fix',
              need: 'klaviyo',
              fix: { label: 'Connect', href: '/settings?section=connections' }
            },
            view().items[2]!
          ]
        })}
      />
    )
    await passFit()
    expect(screen.getByRole('link', { name: 'Connect' })).toHaveAttribute(
      'href',
      '/settings?section=connections'
    )
    expect(
      await screen.findByRole('button', { name: 'Fix 1 to go live' })
    ).toBeEnabled()
  })

  it('says a quiet line, and lets the owner go live as before', async () => {
    mocks.pages.mockResolvedValue({ line: 'missing', pages: 1, tools: [] })
    render(<ReadyScreen view={view({ ...live, install })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Use the new one' }))
    await passFit()
    expect(
      await screen.findByRole('button', { name: 'Check it' })
    ).toBeVisible()
    expect(checks()).not.toHaveTextContent('GROS line')
    expect(goLive()).toBeEnabled()
  })

  it('says nothing of a quiet line GROS just saw, or with no popup live', async () => {
    const first = render(<ReadyScreen view={view({ ...live, install })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Use the new one' }))
    await passFit()
    expect(checks()).toHaveTextContent('It is in your store')
    first.unmount()
    mocks.pages.mockResolvedValue({ line: 'unknown', pages: 0, tools: [] })
    render(<ReadyScreen view={view({ install })} />)
    await passFit()
    expect(screen.queryByText(/stopped hearing/)).toBeNull()
  })
})

describe('the welcome email', () => {
  const withWelcome = (
    action: 'turn_on_welcome' | 'make_welcome',
    isOwner = true
  ) =>
    view({
      isOwner,
      items: [
        ...view().items,
        {
          id: 'welcome',
          label: 'Welcome email',
          value: 'Made as a draft.',
          state: 'note',
          action
        }
      ]
    })
  it('turns on with the owner’s one click, and only the owner’s', async () => {
    mocks.turnOn.mockResolvedValue({ message: 'On.' })
    const first = render(<ReadyScreen view={withWelcome('turn_on_welcome')} />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Turn on the welcome email' })
    )
    await waitFor(() => expect(mocks.turnOn).toHaveBeenCalled())
    expect(
      screen.getByText(/goes to everyone added to this list in Klaviyo/)
    ).toBeVisible()
    first.unmount()
    render(<ReadyScreen view={withWelcome('turn_on_welcome', false)} />)
    expect(screen.getByText('The workspace owner turns it on')).toBeVisible()
    expect(
      screen.queryByRole('button', { name: 'Turn on the welcome email' })
    ).toBeNull()
  })
  it('is made here, before Go live', async () => {
    mocks.make.mockResolvedValue({ message: 'Made.' })
    render(<ReadyScreen view={withWelcome('make_welcome')} />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Make the welcome email' })
    )
    await waitFor(() => expect(mocks.make).toHaveBeenCalled())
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
    expect(results.at(-1)).toEqual({
      failed: ['phone'],
      steps: ['signup']
    })
    frameEvent(phone!, { type: 'fit', step: 'signup', ok: true })
    expect(results.at(-1)).toBe('ok')
  })

  it('says so when a size never reports, instead of checking for ever', () => {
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
    act(() => {
      vi.advanceTimersByTime(fitWaitMs)
    })
    expect(results).toEqual(['unknown'])
  })
})
