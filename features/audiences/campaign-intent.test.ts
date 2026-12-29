import { describe, expect, it } from 'vitest'
import { buildInsights } from './insights'
import { sampleCustomerData } from './insights-sample'
import {
  audienceCampaignHref,
  audienceContext,
  resolveAudienceIntent
} from './campaign-intent'
import {
  openingContext,
  openingQuery
} from '@/features/campaign-workspace/creation'

const insights = buildInsights(
  sampleCustomerData(Date.parse('2026-12-09T12:00:00Z'))
)!

describe('audience campaign intent', () => {
  it('resolves only current workspace ideas and exact active IDs', () => {
    expect(
      resolveAudienceIntent(insights, false, 'idea:due_second')
    ).toMatchObject({
      name: 'Due for a second order',
      segmentId: null,
      sample: false
    })
    const segment = insights.segments![0]!
    expect(
      resolveAudienceIntent(insights, false, `segment:${segment.id}`)
    ).toMatchObject({ segmentId: segment.id, name: segment.name })
    expect(
      resolveAudienceIntent(insights, false, 'segment:another-tenant')
    ).toBeNull()
    expect(
      resolveAudienceIntent(insights, false, 'idea:just_bought')
    ).toBeNull()
    expect(
      resolveAudienceIntent(insights, false, `segment:${segment.name}`)
    ).toBeNull()
    expect(
      resolveAudienceIntent(
        { ...insights, segments: [{ ...segment, active: false }] },
        false,
        `segment:${segment.id}`
      )
    ).toBeNull()
  })
  it('preserves selection and reference through campaign URLs and conversation resumes', () => {
    const audience = resolveAudienceIntent(insights, false, 'idea:due_second')!
    const opening = {
      mode: 'single' as const,
      date: '2026-12-10',
      audience,
      reference: 'chosen-reference'
    }
    const query = new URLSearchParams(openingQuery(opening))
    expect(query.get('audience')).toBe(audience.key)
    expect(query.get('reference')).toBe('chosen-reference')
    expect(audienceCampaignHref(audience.key, opening.reference)).toContain(
      'audience=idea%3Adue_second'
    )
    expect(openingContext(opening)).toContain('not a saved Klaviyo segment')
    expect(openingContext(opening)).toContain(
      'Never fall back to another audience or all subscribers'
    )
  })
  it('requires sample protection and real recipient verification, without inventing counts', () => {
    const partial = resolveAudienceIntent(
      { ...insights, window: { ...insights.window, complete: false } },
      false,
      'idea:due_second'
    )!
    expect(audienceContext(partial)).toContain('may have bought before')
    const audience = resolveAudienceIntent(insights, true, 'idea:due_second')!
    expect(audienceContext(audience)).toContain(
      'sample data: do not create a live recipient selection'
    )
    expect(audienceContext()).toBe('')
    const empty = {
      v: 1 as const,
      empty: true as const,
      readAt: '2026-12-09T00:00:00Z',
      segments: null,
      lists: null
    }
    expect(resolveAudienceIntent(empty, false, 'idea:due_second')).toBeNull()
  })
})
