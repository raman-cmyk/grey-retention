import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BuildDeliveryControl, CampaignModeControl } from './delivery-controls'
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const reply = (data: unknown) =>
  Promise.resolve({ ok: true, json: async () => data })
describe('campaign delivery controls', () => {
  it('requires a second explicit click to enable autopilot', async () => {
    const fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        mode: {
          mode: fetch.mock.calls.length > 1 ? 'autopilot' : 'manual',
          revision: fetch.mock.calls.length > 1 ? 1 : 0
        }
      })
    }))
    vi.stubGlobal('fetch', fetch)
    render(<CampaignModeControl />)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Autopilot' })).toBeEnabled()
    )
    fireEvent.click(screen.getByRole('button', { name: 'Autopilot' }))
    expect(
      screen.getByRole('group', { name: 'Confirm autopilot' })
    ).toBeVisible()
    expect(fetch).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Enable autopilot' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    expect(
      JSON.parse(
        (fetch.mock.calls[1] as unknown as [string, RequestInit])[1]
          .body as string
      )
    ).toEqual({
      op: 'setMode',
      mode: 'autopilot',
      revision: 0,
      confirmed: true
    })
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
