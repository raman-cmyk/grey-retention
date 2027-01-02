import { describe, it, expect } from 'vitest'
import { canRetryCampaignGeneration } from './campaign-contract'
const model = {
  state: 'unknown' as const,
  draft: null,
  source_path: 'workspace/job/reference.jpg',
  checkpoint: { replica: { inFlight: true } }
}
describe('explicit generation recovery eligibility', () => {
  it('reoffers a failed Claude job while guarding active jobs and accepted or delivered drafts', () => {
    const failed = {
      ...model,
      state: 'failed' as const,
      checkpoint: { referenceEngine: 'client_claude' }
    }
    expect(canRetryCampaignGeneration(failed)).toBe(true)
    expect(canRetryCampaignGeneration({ ...failed, state: 'generating' })).toBe(
      false
    )
    for (const guard of [
      { delivery: {} },
      { scheduleStarted: true },
      { pullbackStarted: true },
      { ownerAccepted: true }
    ])
      expect(
        canRetryCampaignGeneration({
          ...failed,
          checkpoint: { ...failed.checkpoint, ...guard }
        })
      ).toBe(false)
  })
  it('allows a saved model-only result to be retried explicitly', () => {
    expect(canRetryCampaignGeneration(model)).toBe(true)
  })
  it.each([{ delivery: {} }, { scheduleStarted: true }, { replica: null }, {}])(
    'does not replay delivery or an unverified job',
    (checkpoint) => {
      expect(canRetryCampaignGeneration({ ...model, checkpoint })).toBe(false)
    }
  )
  it('keeps a v9 budget-rejected receipt from starting another attempt', () => {
    const stopped = {
      ...model,
      state: 'failed' as const,
      checkpoint: { referenceEngine: 'v9_html' }
    }
    expect(
      canRetryCampaignGeneration({
        ...stopped,
        error:
          '1B-5 stopped (cap_reached). Its saved status must be checked before another request.'
      })
    ).toBe(false)
    expect(
      canRetryCampaignGeneration({
        ...stopped,
        error: 'Check the saved font files.'
      })
    ).toBe(true)
  })
  it('offers recovery for legacy mapper evidence, but blocks a rejected saved guarded request', () => {
    const stopped = {
      ...model,
      state: 'failed' as const,
      checkpoint: { referenceEngine: 'v9_html' }
    }
    expect(
      canRetryCampaignGeneration({
        ...stopped,
        error:
          '1A stopped (rejected_request). Its saved status must be checked before another request.'
      })
    ).toBe(true)
    expect(
      canRetryCampaignGeneration({
        ...stopped,
        error:
          '1A stopped (rejected_request). GROS could not use this saved model request.'
      })
    ).toBe(false)
  })
  it('keeps the review-only layout preview from restarting identical paid stages', () => {
    expect(
      canRetryCampaignGeneration({
        ...model,
        state: 'failed',
        checkpoint: { referenceEngine: 'v9_html', v9: { layoutPreview: true } }
      })
    ).toBe(false)
  })
  it('does not recapture an unknown model request whose saved source is unavailable', () => {
    expect(canRetryCampaignGeneration({ ...model, source_path: null })).toBe(
      false
    )
  })
})
