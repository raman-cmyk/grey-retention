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
