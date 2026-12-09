import { describe, it, expect } from 'vitest'
import { canRetryCampaignGeneration } from './campaign-contract'
const model = {
  state: 'unknown' as const,
  draft: null,
  source_path: 'workspace/job/reference.jpg',
  checkpoint: { replica: { inFlight: true } }
}
describe('explicit generation recovery eligibility', () => {
  it('allows a saved model-only result to be retried explicitly', () => {
    expect(canRetryCampaignGeneration(model)).toBe(true)
  })
  it.each([{ delivery: {} }, { scheduleStarted: true }, { replica: null }, {}])(
    'does not replay delivery or an unverified job',
    (checkpoint) => {
      expect(canRetryCampaignGeneration({ ...model, checkpoint })).toBe(false)
    }
  )
  it('does not recapture an unknown model request whose saved source is unavailable', () => {
    expect(canRetryCampaignGeneration({ ...model, source_path: null })).toBe(
      false
    )
  })
})
