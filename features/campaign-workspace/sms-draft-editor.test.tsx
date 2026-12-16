import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
const call = vi.hoisted(() => vi.fn())
vi.mock('./setup-client', () => ({ setupCall: call }))
import { SmsDraftEditor } from './sms-draft-editor'
const id = '00000000-0000-4000-8000-000000000001'
const draft = {
  id,
  tenant_id: id,
  actor_id: id,
  setup_id: id,
  position: 0,
  title: 'Launch text',
  goal: 'Introduce the product',
  send_at: '2099-04-03T14:00:00Z',
  timezone: 'America/New_York',
  body: '',
  segment_id: null,
  revision: 1,
  created_at: '2026-12-15T00:00:00Z',
  updated_at: '2026-12-15T00:00:00Z'
}
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})
describe('durable SMS copy editing', () => {
  it('opens the stored slot and saves owner copy without inventing consent or scheduling', async () => {
    call.mockResolvedValueOnce({ drafts: [draft] }).mockResolvedValueOnce({
      draft: { ...draft, body: 'Meet our new collection.', revision: 2 }
    })
    render(<SmsDraftEditor setup={id} />)
    await screen.findByLabelText('SMS copy')
    fireEvent.change(screen.getByLabelText('SMS copy'), {
      target: { value: 'Meet our new collection.' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save SMS draft' }))
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Saved · unscheduled'
      )
    )
    expect(call).toHaveBeenLastCalledWith({
      op: 'saveSms',
      id,
      revision: 1,
      body: 'Meet our new collection.',
      segment: null
    })
    expect(
      screen.queryByRole('button', { name: /schedule/i })
    ).not.toBeInTheDocument()
  })
  it('retains edited copy when a concurrent save is refused', async () => {
    call
      .mockResolvedValueOnce({ drafts: [draft] })
      .mockRejectedValueOnce(
        new Error('This SMS draft changed. Reopen its saved version.')
      )
    render(<SmsDraftEditor setup={id} />)
    fireEvent.change(await screen.findByLabelText('SMS copy'), {
      target: { value: 'Keep this edited copy.' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save SMS draft' }))
    await screen.findByRole('alert')
    expect(screen.getByLabelText('SMS copy')).toHaveValue(
      'Keep this edited copy.'
    )
  })
  it('creates one unscheduled draft from the saved revision and opens it for Klaviyo review', async () => {
    const saved = {
      ...draft,
      body: 'The spring collection is here.',
      segment_id: 'SmsOptIn',
      revision: 2
    }
    call.mockResolvedValueOnce({ drafts: [saved] }).mockResolvedValueOnce({
      draft: {
        ...saved,
        klaviyo_draft_attempt: id,
        klaviyo_campaign_id: 'Campaign01'
      }
    })
    render(<SmsDraftEditor setup={id} />)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Create draft in Klaviyo' })
    )
    expect(
      await screen.findByRole('link', { name: 'Review in Klaviyo' })
    ).toHaveAttribute(
      'href',
      'https://www.klaviyo.com/campaign/Campaign01/wizard'
    )
    expect(call).toHaveBeenLastCalledWith({
      op: 'exportSms',
      id,
      revision: 2,
      confirmed: true
    })
    expect(
      screen.queryByRole('button', { name: 'Create draft in Klaviyo' })
    ).toBeNull()
  })
})
