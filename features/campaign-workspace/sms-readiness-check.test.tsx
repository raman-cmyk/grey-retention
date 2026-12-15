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
import { SmsReadinessCheck } from './sms-readiness-check'
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})
describe('SMS readiness display', () => {
  it('checks only on explicit request and explains a missing scope', async () => {
    call.mockResolvedValue({
      sms: {
        configured: false,
        complete: false,
        countries: [],
        reason:
          'Reconnect Klaviyo with sender-config:read to verify SMS readiness.'
      }
    })
    render(<SmsReadinessCheck />)
    expect(call).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Check SMS readiness' }))
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('sender-config:read')
    )
    expect(call).toHaveBeenCalledWith({ op: 'smsReadiness' })
  })
  it('never calls an approved sender proof of recipient consent or a schedule', async () => {
    call.mockResolvedValue({
      sms: { configured: true, complete: true, countries: ['US'], reason: null }
    })
    render(<SmsReadinessCheck />)
    fireEvent.click(screen.getByRole('button', { name: 'Check SMS readiness' }))
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Recipient consent, exclusions and quiet hours still need verification'
      )
    )
    expect(
      screen.queryByRole('button', { name: /schedule/i })
    ).not.toBeInTheDocument()
  })
})
