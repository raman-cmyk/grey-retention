import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
import { ReferenceCampaignModal } from './campaign-modal'

const id = '00000000-0000-4000-8000-000000000001'
const savedNote =
  'Your design is saved. Save draft to keep your campaign edits.'
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
function stubDialog() {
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
}
function campaign(state: string, ready: boolean) {
  return {
    id,
    revision: 1,
    state,
    progress: ready ? null : 'Applying your brand',
    error: null,
    timezone: 'UTC',
    edits: {
      subject: 'Simpler skincare',
      preview: '',
      links: [],
      date: '',
      time: '10:00',
      audience: ''
    },
    reference: { title: 'Selected design', html: null, image: null },
    html: ready ? '<p>preview</p>' : undefined,
    image: null,
    phone: null,
    audiences: [],
    ready,
    sendAt: null,
    schedulingEnabled: false,
    canRetryGeneration: false,
    klaviyoUrl: null
  }
}

describe('download email button', () => {
  it('is hidden while the design is still being made', async () => {
    stubDialog()
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              campaign: {
                ...campaign('generating', false),
                clientClaudeJobId: id
              }
            })
          )
      )
    )
    render(
      <ReferenceCampaignModal
        campaignId={id}
        onClose={() => {}}
        appearance="campaigns"
      />
    )
    expect(
      screen.getByRole('heading', { name: 'Opening your email' })
    ).toBeInTheDocument()
    await screen.findByRole('heading', { name: 'Building your email' })
    expect(screen.queryByRole('button', { name: /Download email/ })).toBeNull()
    expect(screen.queryByText(savedNote)).not.toBeInTheDocument()
  })
  it('appears once the design is done and downloads the HTML file', async () => {
    stubDialog()
    const operations: { op: string; input: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init: RequestInit) => {
        const body = JSON.parse(init.body as string)
        operations.push(body)
        return new Response(
          JSON.stringify(
            body.op === 'download'
              ? {
                  download: {
                    html: '<html>email</html>',
                    filename: 'simpler-skincare.html'
                  }
                }
              : {
                  campaign: {
                    ...campaign('ready', true),
                    edits: {
                      ...campaign('ready', true).edits,
                      date: '2027-01-20',
                      audience: 'Engaged90'
                    },
                    plannedAudience: {
                      id: 'Engaged90',
                      label: 'Engaged 90 days'
                    },
                    schedulingEnabled: true
                  }
                }
          )
        )
      })
    )
    const created = vi.fn(() => 'blob:email')
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() })
    )
    const clicked = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        expect(this.download).toBe('simpler-skincare.html')
      })
    render(<ReferenceCampaignModal campaignId={id} onClose={() => {}} />)
    fireEvent.click(
      await screen.findByRole('button', { name: /Download email/ })
    )
    expect(screen.getByText(savedNote)).toBeInTheDocument()
    expect(
      screen.getByRole('combobox', { name: 'Audience' })
    ).toHaveDisplayValue('Engaged 90 days')
    expect(
      screen.getByRole('button', { name: 'Review schedule' })
    ).toBeDisabled()
    await waitFor(() => expect(clicked).toHaveBeenCalledOnce())
    expect(operations.find((o) => o.op === 'download')?.input).toMatchObject({
      id,
      edits: { subject: 'Simpler skincare' }
    })
  })
})
