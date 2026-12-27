import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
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

  function claudeDraft(
    state: 'failed' | 'generating',
    refusal?: string,
    typed?: object,
    klaviyoLocked = false
  ) {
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
    sessionStorage.clear()
    if (typed)
      sessionStorage.setItem(
        `gros-reference-edits:${id}`,
        JSON.stringify(typed)
      )
    const operations: { op: string; input: Record<string, unknown> }[] = []
    let accepted = false
    let revision = 4
    let edits: unknown = {
      subject: 'First subject',
      preview: '',
      links: [],
      date: '2027-04-01',
      time: '10:00',
      audience: 'engaged'
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init: RequestInit) => {
        const body = JSON.parse(init.body as string)
        operations.push(body)
        if (body.op === 'accept') {
          accepted = true
          revision++
        }
        if (body.op === 'schedule' && refusal)
          return new Response(JSON.stringify({ error: refusal }))
        if (body.op === 'save') {
          edits = body.input.edits
          revision++
        }
        if (body.op === 'revise-draft')
          return new Response(
            JSON.stringify({
              draftRevision: {
                reply: 'Shorter now.',
                changes: [{ target: 'subject', text: 'Short' }],
                next: null
              }
            })
          )
        return new Response(
          JSON.stringify({
            campaign: {
              id,
              revision,
              state: accepted ? 'ready' : state,
              progress: 'Design needs your review',
              error: accepted ? null : 'Check the price.',
              unverified: true,
              sectionLocations: [{ position: 0, label: 'Hero' }],
              draftKey: 'now',
              ...(accepted ? {} : { canAcceptDraft: true }),
              clientClaudeJobId: id,
              mobileOnly: true,
              journey: 'steal',
              html: '<p>Draft</p>',
              timezone: 'UTC',
              edits,
              reference: { title: 'Selected design', html: null, image: null },
              image: null,
              phone: null,
              audiences: [{ id: 'engaged', label: 'Engaged 90 days' }],
              ready: true,
              sendAt: null,
              schedulingEnabled: !klaviyoLocked,
              ...(klaviyoLocked ? { klaviyoLocked } : {}),
              canRetryGeneration: false,
              klaviyoUrl: null
            }
          })
        )
      })
    )
    render(
      <ReferenceCampaignModal
        campaignId={id}
        appearance="campaigns"
        onClose={() => {}}
      />
    )
    return operations
  }

  it('lets the owner approve a shown Claude draft in one step, without an alert', async () => {
    const operations = claudeDraft('failed')
    const approve = await screen.findByRole('button', {
      name: 'Approve and schedule'
    })
    expect(approve).toBeEnabled()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Use this draft' })).toBeNull()
    // Only the subject line sits under the design: no notes, brief or preview.
    expect(screen.queryByText('Check the price.')).toBeNull()
    expect(screen.queryByText('Notes from Claude')).toBeNull()
    expect(screen.queryByText('Campaign brief')).toBeNull()
    expect(screen.queryByText('No preview text')).toBeNull()
    fireEvent.change(screen.getByDisplayValue('First subject'), {
      target: { value: 'My subject' }
    })
    expect(operations.map((o) => o.op)).toEqual(['read'])
    fireEvent.click(approve)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Schedule campaign' })
    )
    await waitFor(() =>
      expect(operations.map((o) => o.op).slice(0, 4)).toEqual([
        'read',
        'accept',
        'save',
        'schedule'
      ])
    )
    expect(operations[1]!.input).toEqual({ id, revision: 4 })
    expect(operations[2]!.input).toMatchObject({
      revision: 5,
      edits: { subject: 'My subject' }
    })
    expect(operations[3]!.input).toMatchObject({ revision: 6 })
  })

  it('offers Claude again when a send check refuses the accepted draft', async () => {
    claudeDraft('failed', 'A link in this email leaves your store.')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Approve and schedule' })
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Schedule campaign' })
    )
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('leaves your store')
    expect(
      within(alert).getByRole('link', { name: 'Open in Claude' })
    ).toBeInTheDocument()
  })

  it('does not put text typed on an earlier design on a new one', async () => {
    for (const [draftKey, subject] of [
      ['old', 'First subject'],
      ['now', 'Typed subject']
    ] as const) {
      claudeDraft('failed', undefined, {
        subject: 'Typed subject',
        date: '2027-05-02',
        draftKey
      })
      expect(await screen.findByDisplayValue(subject)).toBeInTheDocument()
      cleanup()
    }
  })

  it('says why nothing can be scheduled while Klaviyo writing is locked', async () => {
    claudeDraft('failed', undefined, undefined, true)
    expect(
      await screen.findByRole('button', { name: 'Approve and schedule' })
    ).toBeDisabled()
    expect(
      screen.getByText(/GROS is not allowed to change your Klaviyo yet/)
    ).toBeInTheDocument()
  })

  it('keeps Add a section and the download on the design, with the subject under it', async () => {
    claudeDraft('failed')
    const add = await screen.findByRole('button', { name: 'Add a section' })
    const frame = add.closest('.reference-design-frame')!
    expect(frame).toContainElement(screen.getByTitle('Your phone email HTML'))
    expect(frame).toContainElement(
      screen.getByRole('button', { name: 'Download HTML' })
    )
    const subject = screen.getByText('First subject')
    expect(frame).not.toContainElement(subject)
    expect(
      frame.compareDocumentPosition(subject) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it('keeps a chat suggestion applicable after it accepts the draft', async () => {
    const operations = claudeDraft('failed')
    fireEvent.change(await screen.findByLabelText('Tell GROS what to change'), {
      target: { value: 'Shorter subject' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send to GROS' }))
    const apply = await screen.findByRole('button', { name: 'Apply changes' })
    expect(apply).toBeEnabled()
    expect(operations.map((o) => o.op)).toEqual([
      'read',
      'accept',
      'revise-draft'
    ])
    expect(operations[2]!.input).toMatchObject({ revision: 5 })
  })

  it('asks before it stops a design Claude is still improving', async () => {
    claudeDraft('generating')
    expect(
      await screen.findByRole('button', { name: 'Use this draft' })
    ).toBeEnabled()
    expect(
      screen.getByRole('button', { name: 'Approve and schedule' })
    ).toBeDisabled()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
