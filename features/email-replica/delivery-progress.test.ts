import { expect, it } from 'vitest'
import { deliveryProgress, type ReferenceCampaign } from './campaign-contract'

const now = Date.parse('2026-12-28T12:00:00Z')
const read = (
  state: ReferenceCampaign['state'],
  checkpoint: Record<string, unknown> = {},
  available_at = '2026-12-28T11:00:00Z'
) => deliveryProgress({ state, checkpoint, available_at }, now)

it('counts only what each step of the push really saved', () => {
  const templates = [{ id: 'T1' }]
  expect(read('pushing')?.done).toBe(0)
  expect(read('pushing', { delivery: { templates: [] } })?.done).toBe(0)
  expect(
    read('pushing', { delivery: { state: 'started', templates } })?.done
  ).toBe(1)
  const delivery = { state: 'drafted', templates }
  expect(read('scheduling', { delivery })?.done).toBe(2)
  expect(read('scheduling', { delivery, scheduleStarted: true })?.done).toBe(3)
  expect(read('scheduled', { delivery, scheduleStarted: true })?.done).toBe(4)
})

it('starts again when a campaign pulled back to draft is approved again', () => {
  expect(
    read('pushing', {
      delivery: { state: 'drafted', templates: [{ id: 'T1' }] }
    })?.done
  ).toBe(0)
})

it('says a push waits only while its next try is still ahead', () => {
  expect(read('pushing', {}, '2026-12-28T12:01:00Z')?.waiting).toBe(true)
  expect(read('pushing')?.waiting).toBe(false)
})

it('is not a delivery before anything was pushed', () => {
  expect(read('ready')).toBeNull()
  expect(read('failed', { delivery: { state: 'started' } })).toBeNull()
  // A design attempt that could not be confirmed never reached Klaviyo.
  expect(read('unknown', { replica: { inFlight: true } })).toBeNull()
  expect(read('unknown', { delivery: { state: 'drafted' } })?.done).toBe(2)
})
