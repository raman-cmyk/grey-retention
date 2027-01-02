import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('./design-search', () => ({
  searchCampaignDesigns: vi.fn().mockResolvedValue({ items: [], error: null })
}))
import { installDialogPolyfill } from '@/tests/helpers/dialog-polyfill'
import { CampaignSetupPanel } from './setup-panel'
import { setupFixture } from '@/tests/fixtures/campaign-setup'
const call = vi.hoisted(() => vi.fn())
vi.mock('./setup-client', () => ({ setupCall: call }))
vi.mock('@/features/email-replica/campaign-modal', () => ({
  ReferenceCampaignModal: ({
    campaignId,
    embedded
  }: {
    campaignId: string
    embedded?: boolean
  }) => (
    <section aria-label="Generated email" data-embedded={embedded}>
      {campaignId}
    </section>
  )
}))
const id = '00000000-0000-4000-8000-000000000001'
const row = {
  id,
  revision: 1,
  input: setupFixture,
  state: 'draft',
  timezone: 'UTC'
}
const preview = {
  timezone: 'UTC',
  audience: { id: 'Engaged90', label: 'Engaged 90 days' },
  messages: [
    {
      index: 0,
      title: 'Product launch',
      date: '2027-02-01',
      time: '10:00',
      channel: 'email_design',
      reason: null
    }
  ],
  warnings: ['Emails are created as drafts.']
}
beforeEach(() => {
  installDialogPolyfill()
  call.mockReset()
  call.mockImplementation(async (x: { op: string }) => {
    if (x.op === 'options')
      return {
        options: {
          timezone: 'UTC',
          products: [{ id: 'one', title: 'Our product' }],
          audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }],
          offers: []
        }
      }
    if (x.op === 'read' || x.op === 'save') return { setup: row }
    if (x.op === 'preview') return { preview }
    if (x.op === 'build')
      return {
        result: { jobs: [{ index: 0, kind: 'email', id }], plannedSms: 1 }
      }
    throw new Error('Unexpected request')
  })
})
afterEach(cleanup)
describe('saved campaign setup journey', () => {
  it('opens a submission recovered by the shared writer without previewing or building again', async () => {
    const design = '33333333-3333-4333-8333-333333333333'
    const result = {
      jobs: [{ index: 0, kind: 'reference', id }],
      plannedSms: 0
    }
    const persist = vi
      .fn()
      .mockResolvedValue({ ...row, state: 'submitted', result })
    const guided = {
      request: design,
      row: null,
      title: () => 'Winter education',
      toDesigns: vi.fn(),
      onInput: vi.fn(),
      onSaved: vi.fn(),
      onBuilt: vi.fn(),
      onBuilding: vi.fn(),
      wait: false,
      rewrite: null,
      onRewrite: vi.fn(),
      autoBuild: true,
      persist
    }
    await act(async () => {
      render(
        <CampaignSetupPanel
          opening={{ mode: 'single', date: '2027-01-12' }}
          today="2027-01-02"
          references={[{ id: design, subject: 'Winter duo' }]}
          seed={{ ...setupFixture, reference: design }}
          guided={guided}
          onDone={vi.fn()}
        />
      )
    })
    expect(
      await screen.findByRole('region', { name: 'Generated email' })
    ).toBeVisible()
    expect(persist).toHaveBeenCalledOnce()
    expect(
      call.mock.calls.some(([x]) => x.op === 'build' || x.op === 'preview')
    ).toBe(false)
  })
  it('starts generation after design selection in the same workflow with the confirmed selections', async () => {
    const design = '33333333-3333-4333-8333-333333333333'
    const result = {
      jobs: [{ index: 0, kind: 'reference', id }],
      plannedSms: 0
    }
    const done = vi.fn(),
      track = vi.fn()
    const opener = vi.spyOn(window, 'open')
    call.mockImplementation(async (x) => {
      if (x.op === 'options')
        return {
          options: {
            timezone: 'America/New_York',
            products: [{ id: 'one', title: 'Our product' }],
            audiences: [
              {
                id: 'PreviousBuyersNoRecentOrders',
                label: 'Previous buyers, excluding seven days'
              }
            ],
            offers: []
          }
        }
      if (x.op === 'save') return { setup: { ...row, input: x.input } }
      if (x.op === 'preview') return { preview }
      if (x.op === 'build') return { result }
      throw new Error('Unexpected request')
    })
    const guided = {
      request: design,
      row: null,
      title: () => 'Winter education',
      toDesigns: vi.fn(),
      onInput: vi.fn(),
      onSaved: vi.fn(),
      onBuilt: vi.fn(),
      onBuilding: vi.fn(),
      wait: false,
      rewrite: null,
      onRewrite: vi.fn(),
      autoBuild: true
    }
    render(
      <CampaignSetupPanel
        opening={{ mode: 'single', date: '2027-01-12' }}
        today="2027-01-02"
        references={[{ id: design, subject: 'Winter duo' }]}
        seed={{
          ...setupFixture,
          title: 'Winter education',
          date: '2027-01-12',
          time: '10:00',
          audience: 'PreviousBuyersNoRecentOrders',
          reference: design
        }}
        guided={guided}
        onDone={done}
        onStealQueued={track}
      />
    )
    expect(
      await screen.findByRole('region', { name: 'Generated email' })
    ).toHaveAttribute('data-embedded', 'true')
    expect(call.mock.calls.find(([x]) => x.op === 'save')?.[0]).toMatchObject({
      request: design,
      input: {
        title: 'Winter education',
        date: '2027-01-12',
        time: '10:00',
        audience: 'PreviousBuyersNoRecentOrders',
        offerCode: null,
        reference: design
      }
    })
    expect(call.mock.calls.filter(([x]) => x.op === 'build')).toHaveLength(1)
    expect(done).not.toHaveBeenCalled()
    expect(track).not.toHaveBeenCalled()
    expect(opener).not.toHaveBeenCalled()
    opener.mockRestore()
  })
  it('recovers a lost build response on Retry generation without creating a second campaign', async () => {
    const result = {
      jobs: [{ index: 0, kind: 'reference', id }],
      plannedSms: 0
    }
    const design = '33333333-3333-4333-8333-333333333333'
    let accepted = false
    const normal = call.getMockImplementation()!
    call.mockImplementation(async (x) => {
      if (x.op === 'build') {
        accepted = true
        throw new TypeError('Connection lost after submission')
      }
      if (x.op === 'read' && accepted)
        return { setup: { ...row, state: 'submitted', result } }
      return normal(x)
    })
    const guided = {
      request: design,
      row: null,
      title: () => 'Winter education',
      toDesigns: vi.fn(),
      onInput: vi.fn(),
      onSaved: vi.fn(),
      onBuilt: vi.fn(),
      onBuilding: vi.fn(),
      wait: false,
      rewrite: null,
      onRewrite: vi.fn(),
      autoBuild: true
    }
    render(
      <CampaignSetupPanel
        opening={{ mode: 'single', date: '2027-01-12' }}
        today="2027-01-02"
        references={[{ id: design, subject: 'Winter duo' }]}
        seed={{ ...setupFixture, reference: design }}
        guided={guided}
        onDone={vi.fn()}
      />
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Retry generation' })
    )
    expect(
      await screen.findByRole('region', { name: 'Generated email' })
    ).toBeVisible()
    expect(call.mock.calls.filter(([x]) => x.op === 'save')).toHaveLength(1)
    expect(call.mock.calls.filter(([x]) => x.op === 'build')).toHaveLength(1)
  })
  it.each([
    ['names products picked in the planner', ['one'], false],
    ['asks again when a picked product is gone', ['gone'], true]
  ])('%s', async (_, productIds, asks) => {
    render(
      <CampaignSetupPanel
        opening={{ mode: 'sequence', date: '2027-02-01', purpose: 'restock' }}
        today="2026-12-15"
        references={[]}
        seed={{
          mode: 'sequence',
          playbook: 'restock',
          productIds,
          brief: 'It is back'
        }}
        onDone={vi.fn()}
      />
    )
    expect(
      await screen.findByText(
        asks ? 'Products · choose up to 3' : 'Products: Our product'
      )
    ).toBeVisible()
    expect(
      screen.queryByRole('checkbox', { name: 'Our product' }) !== null
    ).toBe(asks)
    if (!asks) fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    const box = screen.getByRole('checkbox', { name: 'Our product' })
    // A product that is gone is not kept where nobody can untick it.
    if (asks) {
      expect(box).not.toBeChecked()
      expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled()
      fireEvent.click(box)
    }
    expect(box).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() =>
      expect(call).toHaveBeenCalledWith(
        expect.objectContaining({
          op: 'save',
          input: expect.objectContaining({ productIds: ['one'] })
        })
      )
    )
  })
  it('offers a sync check without claiming that a missing audience needs a connection', async () => {
    call.mockResolvedValueOnce({
      options: { timezone: 'UTC', products: [], audiences: [], offers: [] }
    })
    render(
      <CampaignSetupPanel
        opening={{ mode: 'single', date: '2027-02-01' }}
        today="2026-12-15"
        references={[]}
        onDone={vi.fn()}
      />
    )
    const link = await screen.findByRole('link', {
      name: 'Check audience sync'
    })
    expect(link).toHaveAttribute('href', '/audiences?tab=segments')
    expect(screen.queryByText('Engaged 90 days is unavailable.')).toBeNull()
    expect(screen.queryByRole('link', { name: /connect/i })).toBeNull()
  })
  it('never swaps a chosen group for the engaged audience', async () => {
    call.mockResolvedValueOnce({
      options: {
        timezone: 'UTC',
        products: [],
        audiences: [{ id: 'E90', label: 'Engaged 90 days' }],
        offers: []
      }
    })
    render(
      <CampaignSetupPanel
        opening={{
          mode: 'single',
          date: '2027-02-01',
          audience: {
            key: 'idea:full_price',
            name: 'Full-price fans',
            rule: 'Never with a discount code',
            people: 296,
            segmentId: null,
            sample: false
          }
        }}
        today="2026-12-15"
        references={[]}
        onDone={vi.fn()}
      />
    )
    expect(
      await screen.findByText(/Full-price fans is not a segment in Klaviyo yet/)
    ).toBeInTheDocument()
    expect(screen.getByLabelText(/^Who/)).toHaveValue('')
  })
  it('restores choices, saves a revision before preview, and requires a separate build click', async () => {
    render(
      <CampaignSetupPanel
        opening={{ mode: 'single', date: '2027-02-01' }}
        today="2026-12-15"
        references={[]}
        resume={id}
        onDone={vi.fn()}
      />
    )
    await screen.findByDisplayValue('Introduce our new product.')
    fireEvent.click(screen.getByRole('button', { name: 'Set it up' }))
    await screen.findByText('Emails are created as drafts.')
    expect(call).toHaveBeenCalledWith(
      expect.objectContaining({
        op: 'save',
        id,
        revision: 1,
        input: setupFixture
      })
    )
    expect(call.mock.calls.some(([x]) => x.op === 'build')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Create drafts' }))
    await screen.findByRole('heading', { name: '2 messages set up' })
    expect(call).toHaveBeenCalledWith({
      op: 'build',
      id,
      revision: 1,
      confirmed: true
    })
    expect(
      screen.getByText(
        /1 SMS draft.*Review recipients and quiet hours in Klaviyo/
      )
    ).toBeInTheDocument()
  })
  it('retains an edited brief when saving fails instead of closing or claiming success', async () => {
    render(
      <CampaignSetupPanel
        opening={{ mode: 'single', date: '2027-02-01' }}
        today="2026-12-15"
        references={[]}
        resume={id}
        onDone={vi.fn()}
      />
    )
    const brief = await screen.findByDisplayValue('Introduce our new product.')
    fireEvent.change(brief, { target: { value: 'Keep this local edit.' } })
    call.mockRejectedValueOnce(new Error('The setup changed. Reopen it.'))
    fireEvent.click(screen.getByText('Products and campaign details'))
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('setup changed')
    )
    expect(brief).toHaveValue('Keep this local edit.')
    expect(call.mock.calls.some(([x]) => x.op === 'build')).toBe(false)
  })
})

describe('Steal check and build', () => {
  const reference = '00000000-0000-4000-8000-000000000002'

  function open() {
    const basic = call.getMockImplementation()!
    call.mockImplementation(async (x) =>
      x.op === 'build'
        ? {
            result: {
              jobs: [{ index: 0, kind: 'reference', id }],
              plannedSms: 0
            }
          }
        : basic(x)
    )
    const track = vi.fn()
    render(
      <CampaignSetupPanel
        opening={{ mode: 'single', date: '2027-02-01', reference }}
        today="2026-12-15"
        references={[
          {
            id: reference,
            subject: 'Our winter favorites',
            html: '<p>Reference</p>'
          }
        ]}
        editChat={(input) => (
          <div data-testid="real-chat">Editing {input.reference}</div>
        )}
        onStealQueued={track}
        onDone={vi.fn()}
      />
    )
    return track
  }

  it('checks the chosen reference and tracks a scheduled design directly', async () => {
    const track = open()
    const keep = await screen.findByRole('button', {
      name: 'Keep it on schedule'
    })
    const progress = screen.getByRole('list', { name: 'Steal design progress' })
    expect(progress.querySelector('[aria-current="step"]')).toHaveTextContent(
      'Check'
    )
    expect(progress.querySelector('[data-completed="true"]')).toHaveTextContent(
      'Pick an email'
    )
    expect(
      screen.getByRole('region', { name: 'Their design' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('region', { name: 'Your email' })
    ).toHaveTextContent('Yet to be built')
    expect(screen.getByRole('combobox', { name: 'Who' })).toHaveValue(
      'Engaged90'
    )
    expect(screen.getByRole('combobox', { name: 'Offer' })).toHaveDisplayValue(
      'Match the reference with an approved offer'
    )
    expect(
      screen.getByRole('button', { name: 'Design it right now' })
    ).toBeEnabled()
    fireEvent.click(keep)
    await screen.findByRole('heading', {
      name: 'Waiting for your Claude design task'
    })
    expect(screen.queryByText(/messages? set up/)).not.toBeInTheDocument()
    expect(call).toHaveBeenCalledWith(
      expect.objectContaining({
        op: 'save',
        input: expect.objectContaining({
          mode: 'steal',
          title: 'Our winter favorites',
          audience: 'Engaged90',
          productIds: ['one'],
          offerCode: null
        })
      })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Track design' }))
    expect(track).toHaveBeenCalledWith(id)
    expect(call.mock.calls.filter(([x]) => x.op === 'build')).toHaveLength(1)
  })

  it('as the Check step of Send an email, saves nothing until he says build', async () => {
    const guided = {
      request: '22222222-2222-4222-8222-222222222222',
      row: null,
      title: () => 'A sale: One',
      toDesigns: vi.fn(),
      onInput: vi.fn(),
      onSaved: vi.fn(),
      onBuilt: vi.fn(),
      onBuilding: vi.fn(),
      wait: false,
      rewrite: null,
      onRewrite: vi.fn()
    }
    const design = '33333333-3333-4333-8333-333333333333'
    render(
      <CampaignSetupPanel
        opening={{ mode: 'single', date: '2027-02-01' }}
        today="2026-12-15"
        references={[{ id: design, subject: 'Winter' }]}
        seed={{
          mode: 'single',
          brief: 'A sale.',
          productIds: ['one'],
          audience: 'Engaged90',
          reference: design
        }}
        editChat={() => <p>Chat</p>}
        guided={guided}
        onDone={vi.fn()}
      />
    )
    const keep = await screen.findByRole('button', {
      name: 'Keep it on schedule'
    })
    await new Promise((done) => setTimeout(done, 1700))
    const saves = () => call.mock.calls.filter(([x]) => x.op === 'save')
    expect(saves()).toHaveLength(0)
    expect(screen.queryByText('Chat')).toBeNull()
    // The chat around it shows the steps.
    expect(screen.queryByRole('list', { name: /progress/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    expect(guided.toDesigns).toHaveBeenCalledOnce()
    fireEvent.change(screen.getByLabelText('Brief'), {
      target: { value: 'A sale. Ends Sunday.' }
    })
    expect(guided.onInput).toHaveBeenLastCalledWith(
      expect.objectContaining({ brief: 'A sale. Ends Sunday.' })
    )
    fireEvent.click(keep)
    await vi.waitFor(() => expect(guided.onBuilt).toHaveBeenCalledOnce())
    expect(guided.onBuilt).toHaveBeenCalledWith(true)
    await vi.waitFor(() =>
      expect(guided.onBuilding.mock.calls).toEqual([[true], [false]])
    )
    expect(guided.onSaved).toHaveBeenCalledOnce()
    expect(saves()).toHaveLength(1)
    expect(saves()[0]![0]).toMatchObject({
      request: guided.request,
      input: { title: 'A sale: One' }
    })
  })

  it('opens Claude with the confirmed job and retains the explicit offer choice', async () => {
    open()
    const replace = vi.fn()
    const opener = vi.spyOn(window, 'open').mockReturnValue({
      closed: false,
      location: { replace },
      opener: null
    } as unknown as Window)
    try {
      const now = await screen.findByRole('button', {
        name: 'Design it right now'
      })
      fireEvent.change(screen.getByRole('combobox', { name: 'Offer' }), {
        target: { value: '' }
      })
      fireEvent.click(now)
      await screen.findByRole('heading', { name: 'Claude is opening' })
      expect(replace).toHaveBeenCalledOnce()
      const url = new URL(replace.mock.calls[0]![0] as string)
      expect(url.origin).toBe('https://claude.ai')
      expect(url.searchParams.get('q')).toContain(id)
      expect(call).toHaveBeenCalledWith(
        expect.objectContaining({
          op: 'save',
          input: expect.objectContaining({
            offerCode: null,
            referenceOffer: 'none'
          })
        })
      )
    } finally {
      opener.mockRestore()
    }
  })

  it('retains reference, brief editing, GROS chat, and product search during Check', async () => {
    open()
    const brief = await screen.findByRole('textbox', { name: 'Brief' })
    fireEvent.change(brief, {
      target: { value: 'Focus on the winter routine' }
    })
    expect(brief).toHaveValue('Focus on the winter routine')
    fireEvent.click(
      screen.getByText('Want to change anything about the brief?')
    )
    expect(screen.getByTestId('real-chat')).toHaveTextContent(reference)
    const search = screen.getByRole('searchbox', { name: 'Search products' })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Our product' }))
    fireEvent.change(search, { target: { value: 'missing' } })
    expect(
      screen.queryByRole('checkbox', { name: 'Our product' })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Keep it on schedule' })
    ).toBeDisabled()
    expect(call.mock.calls.some(([x]) => x.op === 'build')).toBe(false)
  })

  it('keeps Check open when validation fails', async () => {
    open()
    const keep = await screen.findByRole('button', {
      name: 'Keep it on schedule'
    })
    call.mockImplementation(async (x) => {
      if (x.op === 'save') return { setup: row }
      if (x.op === 'preview')
        throw new Error('The selected product is no longer available.')
      throw new Error('Unexpected request')
    })
    fireEvent.click(keep)
    await screen.findByRole('alert')
    expect(call.mock.calls.some(([x]) => x.op === 'build')).toBe(false)
    expect(keep).toBeInTheDocument()
  })
})

describe('Fix it right here (ONB-203)', () => {
  const refusal = (message: string, need: string) =>
    Object.assign(new Error(message), { need })
  const refuse = (op: string, error: Error, options?: object) => {
    const basic = call.getMockImplementation()!
    let refused = false
    call.mockImplementation(async (x: { op: string }) => {
      if (x.op === op && !refused) {
        refused = true
        throw error
      }
      if (x.op === 'options' && options && refused) return { options }
      return basic(x)
    })
  }
  const open = (resume?: string) =>
    render(
      <CampaignSetupPanel
        opening={{ mode: 'single', date: '2027-02-01' }}
        today="2026-12-15"
        references={[]}
        resume={resume}
        onDone={vi.fn()}
      />
    )

  it('swaps a product that is gone and keeps every other choice', async () => {
    refuse('preview', refusal('No longer available.', 'product'), {
      timezone: 'UTC',
      products: [{ id: 'two', title: 'Second product' }],
      audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }],
      offers: []
    })
    open(id)
    const brief = await screen.findByDisplayValue('Introduce our new product.')
    fireEvent.click(screen.getByRole('button', { name: 'Set it up' }))
    const dialog = await screen.findByRole('dialog', {
      name: 'This email needs another product'
    })
    expect(dialog).toHaveTextContent('Second product')
    // The draft was stored before the refusal, so it says so.
    expect(dialog).toHaveTextContent('Your campaign is saved')
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Use it' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(brief).toHaveValue('Introduce our new product.')
    fireEvent.click(screen.getByRole('button', { name: 'Set it up' }))
    await screen.findByRole('button', { name: 'Create drafts' })
    expect(call).toHaveBeenCalledWith(
      expect.objectContaining({
        op: 'save',
        input: { ...setupFixture, productIds: ['two'] }
      })
    )
  })

  it('leaves out a code that ended only when the owner says so', async () => {
    refuse('preview', refusal('The selected offer expires.', 'codes'))
    open(id)
    await screen.findByDisplayValue('Introduce our new product.')
    fireEvent.click(screen.getByRole('button', { name: 'Set it up' }))
    expect(
      await screen.findByRole('dialog', { name: 'This code can’t be used' })
    ).toHaveTextContent('The selected offer expires.')
    fireEvent.click(screen.getByRole('button', { name: 'Leave it out' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(call.mock.calls.some(([x]) => x.op === 'build')).toBe(false)
  })

  it('says to connect Klaviyo, and never claims a draft that is not stored', async () => {
    refuse('options', refusal('Klaviyo is not connected yet', 'klaviyo'))
    open()
    const dialog = await screen.findByRole('dialog', {
      name: 'This needs your Klaviyo'
    })
    expect(dialog).not.toHaveTextContent('is saved')
    const link = screen.getByRole('link', { name: /^Connect/ })
    expect(link).toHaveAttribute('href', '/settings?section=connections')
    // Nothing is stored, so the link leaves this tab as it is.
    expect(link).toHaveAttribute('target', '_blank')
  })

  it('with no product at all, offers the products or an SMS', async () => {
    call.mockImplementation(async (x: { op: string }) => {
      if (x.op === 'options')
        return {
          options: { timezone: 'UTC', products: [], audiences: [], offers: [] }
        }
      throw new Error('Unexpected request')
    })
    open()
    const button = await screen.findByRole('button', { name: 'Set it up' })
    fireEvent.click(button)
    expect(
      await screen.findByRole('dialog', { name: 'This email needs a product' })
    ).not.toHaveTextContent('is saved')
    fireEvent.click(screen.getByRole('button', { name: 'Switch' }))
    expect(
      await screen.findByRole('button', { name: 'SMS', pressed: true })
    ).toBeVisible()
    expect(call.mock.calls.every(([x]) => x.op === 'options')).toBe(true)
  })
})
