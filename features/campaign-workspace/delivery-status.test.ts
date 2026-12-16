import { describe, expect, it } from 'vitest'
import { deliveryStatus } from './delivery-status'
const stale = {
  status: 'scheduled',
  scheduled_for: '2099-01-01T00:00:00Z',
  sent_at: null
}
const job = {
  intent: 'pullback',
  state: 'checking',
  send_at: stale.scheduled_for,
  progress: ''
}
describe('calendar delivery truth', () => {
  it('shows a pending pullback over a stale scheduled sync', () =>
    expect(deliveryStatus(stale, job)).toMatchObject({
      state: 'working',
      label: 'Pulling back'
    }))
  it('shows a confirmed draft over a stale scheduled sync', () =>
    expect(deliveryStatus(stale, { ...job, state: 'ready' }).state).toBe(
      'ready'
    ))
  it('keeps an uncertain provider result visible', () =>
    expect(deliveryStatus(stale, { ...job, state: 'unknown' })).toMatchObject({
      state: 'failed',
      label: 'Check provider status'
    }))
  it('prioritizes a confirmed sent record', () =>
    expect(
      deliveryStatus(
        { ...stale, status: 'sent', sent_at: '2099-01-01T01:00:00Z' },
        job
      )
    ).toMatchObject({ state: 'sent', at: '2099-01-01T01:00:00Z' }))
})
