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

  it('lets the owner take a held Claude draft and edits its latest text', async () => {
    for (const [name, open] of [
      ['showModal', true],
      ['close', false]
    ] as const)
      Object.defineProperty(HTMLDialogElement.prototype, name, {
        configurable: true,
        value: function (this: HTMLDialogElement) {
          this.open = open
        }
      })
    const operations: { op: string; input: unknown }[] = []
    let accepted = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init: RequestInit) => {
        const body = JSON.parse(init.body as string)
        operations.push(body)
        if (body.op === 'accept') accepted = true
        return new Response(
          JSON.stringify({
            campaign: {
              id,
              revision: accepted ? 5 : 4,
              state: accepted ? 'ready' : 'failed',
              progress: 'Design needs your review',
              error: accepted ? null : 'Check the price.',
              ...(accepted ? {} : { canAcceptDraft: true }),
              clientClaudeJobId: id,
              html: '<p>Draft</p>',
              timezone: 'UTC',
              edits: {
                subject: accepted ? 'Final subject' : 'First subject',
                preview: '',
                links: [],
                date: '',
                time: '10:00',
                audience: ''
              },
              reference: { title: 'Selected design', html: null, image: null },
              image: null,
              phone: null,
              audiences: [{ id: 'engaged', label: 'Engaged 90 days' }],
              ready: true,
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
    const use = await screen.findByRole('button', { name: 'Use this draft' })
    expect(screen.getByRole('alert')).toHaveTextContent('Check the price.')
    expect(screen.getByRole('link', { name: 'Open in Claude' })).toBeVisible()
    expect(screen.getByDisplayValue('First subject')).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Audience'), {
      target: { value: 'engaged' }
    })
    expect(
      JSON.parse(sessionStorage.getItem(`gros-reference-edits:${id}`)!)
    ).toMatchObject({ subject: '', links: [], audience: 'engaged' })
    fireEvent.click(use)
    expect(await screen.findByDisplayValue('Final subject')).toBeInTheDocument()
    expect(screen.getByLabelText('Audience')).toHaveValue('engaged')
    expect(screen.queryByRole('button', { name: 'Use this draft' })).toBeNull()
    expect(operations.find((o) => o.op === 'accept')?.input).toEqual({
      id,
      revision: 4
    })
  })
})
