import { describe, expect, it } from 'vitest'
import {
  describedSegmentBody,
  type DescribedSegment
} from '@/lib/providers/klaviyo/described-segment'
import { matchAudience, type AudienceCandidate } from './audience-match'

const input: DescribedSegment = {
  channel: 'email',
  timezone: 'UTC',
  metrics: {
    placedOrder: 'Ord',
    openedEmail: null,
    clickedEmail: null,
    viewedProduct: null,
    addedToCart: null,
    startedCheckout: null
  },
  segment: {
    name: 'Mask buyers, no recent order',
    include: [
      {
        kind: 'bought_product',
        products: ['Clay Mask', 'Night Mask'],
        withinDays: null
      }
    ],
    exclude: [{ kind: 'purchased', atLeast: 1, withinDays: 7 }]
  }
}
const candidate = (
  segment = input.segment,
  name = 'Other name',
  id = 'Existing'
): AudienceCandidate => ({
  id,
  attributes: {
    name,
    is_active: true,
    definition: describedSegmentBody({ ...input, segment }).data.attributes
      .definition
  }
})

describe('existing audience conditions', () => {
  it('reuses differently named segments, including reordered rules and product sets', () => {
    const s = candidate({
      ...input.segment,
      include: [
        {
          kind: 'bought_product',
          products: ['Night Mask', 'Clay Mask'],
          withinDays: null
        }
      ]
    })
    const definition = s.attributes.definition as {
      condition_groups: unknown[]
    }
    definition.condition_groups.reverse()
    expect(matchAudience(input, [s])).toEqual({
      id: 'Existing',
      label: 'Other name'
    })
  })
  it('never treats the same name as proof of the same conditions', () => {
    expect(
      matchAudience(input, [
        candidate({ ...input.segment, exclude: [] }, input.segment.name)
      ])
    ).toBeNull()
  })
  it('can reuse a segment without the redundant campaign marketing eligibility rule', () => {
    const s = candidate()
    const definition = s.attributes.definition as {
      condition_groups: unknown[]
    }
    definition.condition_groups.shift()
    expect(matchAudience(input, [s])?.id).toBe('Existing')
  })
  it('reuses a base plus an existing recent-order exclusion for this campaign', () => {
    expect(
      matchAudience(input, [
        candidate(
          { ...input.segment, exclude: [] },
          'Product customers',
          'Base'
        ),
        candidate(
          {
            name: 'Recent order',
            include: [{ kind: 'purchased', atLeast: 1, withinDays: 7 }],
            exclude: []
          },
          'Recent buyers',
          'Recent'
        )
      ])
    ).toEqual({ id: 'Base', label: input.segment.name, excluded: ['Recent'] })
  })
  it('handles an exclusion expressed as not-purchased in include', () => {
    const s = {
      ...input,
      segment: {
        ...input.segment,
        include: [
          ...input.segment.include,
          { kind: 'not_purchased' as const, withinDays: 7 }
        ],
        exclude: []
      }
    }
    expect(matchAudience(s, [candidate()])?.id).toBe('Existing')
  })
  it('rejects inactive, unreadable, broader or different-product audiences', () => {
    const s = candidate()
    s.attributes.is_active = false
    expect(
      matchAudience(input, [
        s,
        { id: 'Bad', attributes: { name: 'Bad', definition: {} } },
        candidate({
          ...input.segment,
          include: [
            {
              kind: 'bought_product',
              products: ['Clay Mask'],
              withinDays: null
            }
          ]
        })
      ])
    ).toBeNull()
  })
})
