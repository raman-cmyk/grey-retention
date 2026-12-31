import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const router = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn()
}))
const path = vi.hoisted(() => ({ now: '/plan' }))
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => path.now
}))
import { BuildDeliveryControl, CampaignModeControl } from './delivery-controls'
beforeEach(() => {
  path.now = '/plan'
  // jsdom has no dialogs and no motion setting.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false
  }
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  router.push.mockReset()
  router.refresh.mockReset()
})
const reply = (data: unknown) =>
  Promise.resolve({ ok: true, json: async () => data })
describe('campaign delivery controls', () => {
  const modeServer = (start: 'manual' | 'autopilot', fails = 0) => {
    let mode: string = start
    let revision = 0
    const saved: unknown[] = []
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      const input = JSON.parse(init.body as string)
      if (input.op === 'setMode') {
        saved.push(input)
        if (fails-- > 0)
          return {
            ok: false,
            json: async () => ({ error: 'Campaign mode changed.' })
          }
        mode = input.mode
        revision++
      }
      return { ok: true, json: async () => ({ mode: { mode, revision } }) }
    })
    vi.stubGlobal('fetch', fetch)
    return saved
  }
  const choose = async (name: string) => {
    await waitFor(() =>
      expect(screen.getByRole('button', { name })).toBeEnabled()
    )
    fireEvent.click(screen.getByRole('button', { name }))
    return screen.findByRole('dialog', { name })
  }
  it('explains Autopilot first, turns it on with its own button and goes to Home', async () => {
    const saved = modeServer('manual')
    render(<CampaignModeControl />)
    const window = await choose('Autopilot')
    expect(window).toHaveTextContent('No old draft goes out before you answer')
    expect(saved).toEqual([])
    expect(router.push).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Turn on Autopilot' }))
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/home'))
    expect(saved).toEqual([
      { op: 'setMode', mode: 'autopilot', revision: 0, confirmed: true }
    ])
  })
  it('changes nothing when the window is closed', async () => {
    const saved = modeServer('manual')
    render(<CampaignModeControl />)
    await choose('Autopilot')
    fireEvent.click(screen.getByRole('button', { name: 'Stay on Manual' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await choose('Autopilot')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(saved).toEqual([])
  })
  it('says what stays scheduled before going back to Manual', async () => {
    const saved = modeServer('autopilot')
    render(<CampaignModeControl />)
    const window = await choose('Manual')
    expect(window).toHaveTextContent(
      'Already scheduled campaigns stay scheduled'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Switch to Manual' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    expect(saved).toHaveLength(1)
    expect(router.push).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Manual' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })
  it('opens the window of the mode that is on without saving it again', async () => {
    const saved = modeServer('autopilot')
    render(<CampaignModeControl />)
    await choose('Autopilot')
    expect(screen.queryByRole('button', { name: /^Stay on/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open Autopilot' }))
    expect(router.push).toHaveBeenCalledWith('/home')
    expect(saved).toEqual([])
  })
  it('on Home the window of Autopilot, already on, only closes', async () => {
    path.now = '/home'
    modeServer('autopilot')
    render(<CampaignModeControl />)
    await choose('Autopilot')
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(router.push).not.toHaveBeenCalled()
  })
  it('on Home it reads the page again instead of going there', async () => {
    path.now = '/home'
    modeServer('manual')
    render(<CampaignModeControl />)
    await choose('Autopilot')
    fireEvent.click(screen.getByRole('button', { name: 'Turn on Autopilot' }))
    await waitFor(() => expect(router.refresh).toHaveBeenCalled())
    expect(router.push).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
  it('does not pull the owner to Home when they left during the save', async () => {
    let finish: (x: unknown) => void = () => {}
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) =>
        JSON.parse(init.body as string).op === 'mode'
          ? {
              ok: true,
              json: async () => ({ mode: { mode: 'manual', revision: 0 } })
            }
          : new Promise((resolve) => (finish = resolve))
      )
    )
    const view = render(<CampaignModeControl />)
    await choose('Autopilot')
    fireEvent.click(screen.getByRole('button', { name: 'Turn on Autopilot' }))
    view.unmount()
    finish({
      ok: true,
      json: async () => ({ mode: { mode: 'autopilot', revision: 1 } })
    })
    await new Promise((done) => setTimeout(done, 20))
    expect(router.push).not.toHaveBeenCalled()
  })
  it('keeps the window open with the reason when the save fails', async () => {
    const saved = modeServer('manual', 1)
    render(<CampaignModeControl />)
    await choose('Autopilot')
    fireEvent.click(screen.getByRole('button', { name: 'Turn on Autopilot' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Campaign mode changed.'
    )
    expect(router.push).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Turn on Autopilot' }))
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/home'))
    expect(saved).toHaveLength(2)
  })
  it('offers only Autopilot and Manual, and starts nothing for a stopped store', async () => {
    const fetch = vi.fn(() => reply({ mode: { mode: 'paused', revision: 2 } }))
    vi.stubGlobal('fetch', fetch)
    render(<CampaignModeControl />)
    expect(await screen.findByText(/Your campaigns are stopped/)).toBeVisible()
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['Autopilot', 'Manual'])
    for (const b of buttons) expect(b).toHaveAttribute('aria-pressed', 'false')
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('cannot pull back the previous campaign while loading a newly selected one', async () => {
    let finish: (x: unknown) => void = () => {}
    const fetch = vi.fn((_url: string, init: RequestInit) => {
      const raw = JSON.parse(init.body as string)
      return raw.build === 'first'
        ? reply({
            job: {
              id: 'job-first',
              revision: 1,
              intent: 'schedule',
              state: 'scheduled',
              send_at: '2099-04-03T10:00:00Z',
              progress: 'Scheduled'
            },
            ready: true,
            date: '2099-04-03',
            time: '10:00',
            timezone: 'UTC'
          })
        : new Promise((resolve) => {
            finish = resolve
          })
    })
    vi.stubGlobal('fetch', fetch)
    const view = render(<BuildDeliveryControl build="first" />)
    await screen.findByRole('button', { name: 'Pull back to draft' })
    view.rerender(<BuildDeliveryControl build="second" />)
    expect(
      screen.queryByRole('button', { name: 'Pull back to draft' })
    ).not.toBeInTheDocument()
    finish({
      ok: true,
      json: async () => ({
        job: null,
        ready: true,
        date: '2099-05-01',
        time: '12:30',
        timezone: 'UTC'
      })
    })
    await screen.findByRole('button', { name: 'Schedule saved campaign' })
    expect(screen.getByLabelText('Date')).toHaveValue('2099-05-01')
    expect(screen.getByLabelText('Time · UTC')).toHaveValue('12:30')
  })
})

it('can retry reading campaign delivery after a dropped request', async () => {
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('Connection lost'))
    .mockImplementationOnce(() =>
      reply({
        job: null,
        ready: true,
        date: '2099-05-01',
        time: '12:30',
        timezone: 'UTC'
      })
    )
  vi.stubGlobal('fetch', fetch)
  render(<BuildDeliveryControl build="retry-fixture" />)
  fireEvent.click(
    await screen.findByRole('button', { name: 'Retry reading delivery' })
  )
  expect(
    await screen.findByRole('button', { name: 'Schedule saved campaign' })
  ).toBeEnabled()
  expect(screen.queryByText('Connection lost')).toBeNull()
})
