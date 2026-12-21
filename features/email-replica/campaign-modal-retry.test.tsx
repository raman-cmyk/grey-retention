import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
import { ReferenceCampaignModal } from './campaign-modal'

const id = '00000000-0000-4000-8000-000000000001'
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('campaign modal model recovery', () => {
  it('shows a durable budget pause without a busy canvas or a new paid-attempt action', async () => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = true
      }
    })
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = false
      }
    })
    const operations: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init: RequestInit) => {
        operations.push(JSON.parse(init.body as string).op)
        return new Response(
          JSON.stringify({
            campaign: {
              id,
              revision: 1,
              state: 'generating',
              cloneBudgetPaused: true,
              progress:
                "Paused at this design's spending limit. Saved work is preserved.",
              error: null,
              timezone: 'UTC',
              edits: {
                subject: '',
                preview: '',
                links: [],
                date: '',
                time: '10:00',
                audience: ''
              },
              reference: { title: 'Selected design', html: null, image: null },
              image: null,
              phone: null,
              audiences: [],
              ready: false,
              sendAt: null,
              schedulingEnabled: false,
              canRetryGeneration: false,
              klaviyoUrl: null
            }
          })
        )
      })
    )
    render(<ReferenceCampaignModal campaignId={id} onClose={() => {}} />)
    await screen.findByText(
      "Paused at this design's spending limit. Saved work is preserved."
    )
    expect(document.querySelector('.reference-brand-canvas')).toHaveAttribute(
      'aria-busy',
      'false'
    )
    expect(document.querySelector('.reference-render-placeholder')).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Try again · uses AI allowance' })
    ).toBeNull()
    expect(operations).toEqual(['read'])
  })
  it('reconnects after a dropped status read and shows the eventual budget stop', async () => {
    vi.useFakeTimers()
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = true
      }
    })
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = false
      }
    })
    const campaign = {
      id,
      revision: 1,
      state: 'generating',
      progress: 'Mapping the reference',
      error: null,
      timezone: 'UTC',
      edits: {
        subject: '',
        preview: '',
        links: [],
        date: '',
        time: '10:00',
        audience: ''
      },
      reference: { title: 'Selected design', html: null, image: null },
      image: null,
      phone: null,
      audiences: [],
      ready: false,
      sendAt: null,
      schedulingEnabled: false,
      canRetryGeneration: false,
      klaviyoUrl: null
    }
    const stopped =
      'The next step exceeded the remaining design allowance. Your completed work is saved.'
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ campaign })))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            campaign: {
              ...campaign,
              state: 'failed',
              progress: 'Stopped at the design allowance',
              error: stopped
            }
          })
        )
      )
    vi.stubGlobal('fetch', fetch)
    render(<ReferenceCampaignModal campaignId={id} onClose={() => {}} />)
    await act(async () => {})
    expect(screen.getByText('Mapping the reference')).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500)
    })
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Rechecking design status'
    )

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500)
    })
    expect(screen.getByRole('alert')).toHaveTextContent(stopped)
    expect(screen.queryByText(/Rechecking design status/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Retry design' })).toBeNull()
    expect(
      fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).op)
    ).toEqual(['read', 'read', 'read'])
  })

  it('reads a stopped job without repeating AI and acknowledges a new attempt only on the retry click', async () => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = true
      }
    })
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = false
      }
    })
    let state = 'unknown'
    const operations: { op: string; input: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init: RequestInit) => {
        const body = JSON.parse(init.body as string)
        operations.push(body)
        if (body.op === 'retry') state = 'generating'
        return new Response(
          JSON.stringify({
            campaign: {
              id,
              revision: 1,
              state,
              progress: 'Model paused',
              error:
                state === 'unknown'
                  ? 'The model did not return a confirmed result.'
                  : null,
              clonePlanGates:
                state === 'unknown'
                  ? [
                      {
                        gate: 'G2',
                        sectionIds: ['s13'],
                        elementIds: ['balm'],
                        reason: 'Balm does not belong in Sun care.',
                        step: 'SLOT_MAPPER'
                      }
                    ]
                  : [],
              timezone: 'UTC',
              edits: {
                subject: '',
                preview: '',
                links: [],
                date: '',
                time: '10:00',
                audience: ''
              },
              reference: { title: 'Selected design', html: null, image: null },
              figmaUrl: 'https://www.figma.com/design/synthetic?node-id=1-2',
              image: 'https://example.test/actual-native.png',
              phone: null,
              audiences: [],
              ready: false,
              sendAt: null,
              schedulingEnabled: false,
              canRetryGeneration: state === 'unknown',
              klaviyoUrl: null
            }
          })
        )
      })
    )
    render(<ReferenceCampaignModal campaignId={id} onClose={() => {}} />)
    const retry = await screen.findByRole('button', {
      name: 'Try again · uses AI allowance'
    })
    expect(
      screen.getByRole('list', { name: 'Design gate failures' })
    ).toHaveTextContent('G2 · s13: Balm does not belong in Sun care.')
    expect(screen.getByRole('link', { name: 'Open in Figma' })).toHaveAttribute(
      'href',
      'https://www.figma.com/design/synthetic?node-id=1-2'
    )
    expect(screen.getByRole('button', { name: 'Phone preview' })).toBeDisabled()
    expect(operations.map((o) => o.op)).toEqual(['read'])
    fireEvent.click(retry)
    await waitFor(() =>
      expect(operations.filter((o) => o.op === 'retry')).toEqual([
        { op: 'retry', input: { id, revision: 1, confirmNewAttempt: true } }
      ])
    )
    expect(operations.filter((o) => o.op === 'start')).toHaveLength(0)
  })
})
