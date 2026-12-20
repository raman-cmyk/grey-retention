import {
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
import { CampaignSetupPanel } from './setup-panel'
import { setupFixture } from '@/tests/fixtures/campaign-setup'
const call = vi.hoisted(() => vi.fn())
vi.mock('./setup-client', () => ({ setupCall: call }))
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

describe('direct reference reuse', () => {
  const reference = '00000000-0000-4000-8000-000000000002'
  function open() {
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
        onDone={vi.fn()}
      />
    )
  }
  it('prefills the setup and creates a draft from a single click without a brief or offer question', async () => {
    open()
    const steal = await screen.findByRole('button', { name: 'Steal design' })
    await waitFor(() => expect(steal).toBeEnabled())
    expect(screen.getByRole('combobox', { name: 'Who' })).toHaveValue(
      'Engaged90'
    )
    expect(
      screen.queryByRole('textbox', { name: 'Tell GROS what this is for' })
    ).not.toBeInTheDocument()
    const offer = screen.getByRole('combobox', { name: 'Offer' })
    expect(offer.closest('details')).not.toHaveAttribute('open')
    expect(offer).toHaveDisplayValue(
      'Match the reference with an approved offer'
    )
    expect(
      screen.queryByRole('region', { name: 'Talk to GROS' })
    ).not.toBeInTheDocument()
    fireEvent.click(steal)
    await screen.findByRole('heading', { name: '2 messages set up' })
    expect(call).toHaveBeenCalledWith(
      expect.objectContaining({
        op: 'save',
        input: expect.objectContaining({
          mode: 'steal',
          title: 'Our winter favorites',
          brief: expect.stringContaining(
            'Follow the campaign goal and offer GROS gives you'
          ),
          audience: 'Engaged90',
          productIds: ['one'],
          offerCode: null
        })
      })
    )
    expect(call.mock.calls.filter(([x]) => x.op === 'build')).toHaveLength(1)
  })
  it('saves an explicit no-offer choice before creating the reference draft', async () => {
    open()
    const steal = await screen.findByRole('button', { name: 'Steal design' })
    await waitFor(() => expect(steal).toBeEnabled())
    fireEvent.click(screen.getByText('1 product selected · Campaign details'))
    fireEvent.change(screen.getByRole('combobox', { name: 'Offer' }), {
      target: { value: '' }
    })
    fireEvent.click(steal)
    await screen.findByRole('heading', { name: '2 messages set up' })
    expect(call).toHaveBeenCalledWith(
      expect.objectContaining({
        op: 'save',
        input: expect.objectContaining({
          mode: 'steal',
          offerCode: null,
          referenceOffer: 'none'
        })
      })
    )
  })
  it('opens real chat only for changes, preserves the selected design, and searches products', async () => {
    open()
    await screen.findByRole('button', { name: 'Make changes' })
    fireEvent.click(screen.getByRole('button', { name: 'Make changes' }))
    expect(
      screen.getByRole('region', { name: 'Talk to GROS' })
    ).toBeInTheDocument()
    expect(screen.getByTestId('real-chat')).toHaveTextContent(reference)
    expect(call.mock.calls.some(([x]) => x.op === 'build')).toBe(false)
    fireEvent.click(screen.getByText('1 product selected · Campaign details'))
    const search = screen.getByRole('searchbox', { name: 'Search products' })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Our product' }))
    fireEvent.change(search, { target: { value: 'missing' } })
    expect(screen.getByText('No matching products')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Steal design' })
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to original' }))
    expect(screen.getByRole('button', { name: 'Steal design' })).toBeDisabled()
  })
  it('keeps the setup open and does not build if validation fails', async () => {
    open()
    const steal = await screen.findByRole('button', { name: 'Steal design' })
    call.mockImplementation(async (x) => {
      if (x.op === 'save') return { setup: row }
      if (x.op === 'preview')
        throw new Error('The selected product is no longer available.')
      throw new Error('Unexpected request')
    })
    fireEvent.click(steal)
    await screen.findByRole('alert')
    expect(call.mock.calls.some(([x]) => x.op === 'build')).toBe(false)
    expect(steal).toBeInTheDocument()
  })
})
