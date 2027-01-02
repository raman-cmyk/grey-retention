import type { DescribedSegment } from '@/lib/providers/klaviyo/described-segment'
import { describedSegmentBody } from '@/lib/providers/klaviyo/described-segment'

/** AND groups, OR conditions and membership values are unordered sets. */
const canonical = (value: unknown, key?: string): unknown => {
  if (Array.isArray(value))
    return [...new Set(value.map((v) => JSON.stringify(canonical(v))))].sort()
  if (
    typeof value === 'string' &&
    ['date', 'start', 'end'].includes(key ?? '') &&
    /^\d{4}-\d\d-\d\dT/.test(value)
  ) {
    const date = Date.parse(value)
    return Number.isFinite(date) ? date : value
  }
  if (!value || typeof value !== 'object') return value
  const record = { ...value } as Record<string, unknown>
  // Counts are nonnegative integers: Klaviyo may return either spelling.
  if (record.type === 'profile-metric' && record.measurement === 'count') {
    const filter = record.measurement_filter as
      Record<string, unknown> | undefined
    if (filter?.operator === 'equals' && filter.value === 0)
      record.measurement_filter = { ...filter, operator: 'less-than', value: 1 }
    if (filter?.operator === 'greater-than' && filter.value === 0)
      record.measurement_filter = {
        ...filter,
        operator: 'greater-than-or-equal',
        value: 1
      }
  }
  return Object.fromEntries(
    Object.entries(record)
      .filter(([, v]) => v != null && !(Array.isArray(v) && !v.length))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => [k, canonical(v, k)])
  )
}
export const sameAudienceRules = (a: unknown, b: unknown) =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))

type Group = { conditions: unknown[] }
const groups = (definition: unknown): Group[] | null => {
  if (!definition || typeof definition !== 'object') return null
  const d = definition as Record<string, unknown>
  if (
    Object.keys(d).some((key) => key !== 'condition_groups') ||
    !Array.isArray(d.condition_groups) ||
    !d.condition_groups.length
  )
    return null
  const result: Group[] = []
  for (const group of d.condition_groups) {
    if (
      !group ||
      typeof group !== 'object' ||
      Object.keys(group).some((key) => key !== 'conditions') ||
      !Array.isArray(group.conditions) ||
      !group.conditions.length
    )
      return null
    result.push(group)
  }
  return result
}
/** Email suppression is enforced by Klaviyo on every campaign, also when
 * the segment itself has no redundant can-receive-marketing condition. */
const sendConditions = (definition: unknown, channel: 'email' | 'sms') => {
  const all = groups(definition)
  if (!all) return null
  const consent = describedSegmentBody({
    channel,
    segment: {
      name: 'Consent',
      include: [{ kind: 'purchased', atLeast: 1, withinDays: null }],
      exclude: []
    },
    metrics: {
      placedOrder: 'Order',
      openedEmail: null,
      clickedEmail: null,
      viewedProduct: null,
      addedToCart: null,
      startedCheckout: null
    },
    timezone: 'UTC'
  }).data.attributes.definition.condition_groups[0]
  // SMS opt-in is never inferred from campaign suppression.
  return channel === 'email'
    ? all.filter((g) => !sameAudienceRules(g, consent))
    : all
}

export type AudienceCandidate = {
  id: string
  attributes: { name: string; is_active?: boolean | null; definition?: unknown }
}
export type AudienceMatch = { id: string; label: string; excluded?: string[] }

/** A conservative semantic match: never widen an unknown definition. */
export function matchAudience(
  input: DescribedSegment,
  candidates: AudienceCandidate[]
): AudienceMatch | null {
  const definition = (segment: DescribedSegment['segment']) =>
    sendConditions(
      describedSegmentBody({ ...input, segment }).data.attributes.definition,
      input.channel
    )
  const target = definition(input.segment)
  const live = candidates.filter((s) => s.attributes.is_active !== false)
  const exact = live.find((s) => {
    const actual = sendConditions(s.attributes.definition, input.channel)
    return actual !== null && sameAudienceRules(actual, target)
  })
  if (exact) return { id: exact.id, label: exact.attributes.name }

  // Reuse a base audience and existing exclusion segments. An exclusion is
  // applied on this campaign only; neither existing segment is changed.
  const negatives = [...input.segment.exclude]
  const include = input.segment.include.filter((rule) => {
    if (rule.kind !== 'not_purchased') return true
    negatives.push({
      kind: 'purchased',
      atLeast: 1,
      withinDays: rule.withinDays
    })
    return false
  })
  if (!negatives.length || !include.length) return null
  const base = definition({ ...input.segment, include, exclude: [] })
  const found = live.find((s) => {
    const actual = sendConditions(s.attributes.definition, input.channel)
    return actual !== null && sameAudienceRules(actual, base)
  })
  if (!found) return null
  const excluded: string[] = []
  for (const rule of negatives) {
    if (
      input.channel === 'email' &&
      rule.kind === 'engaged' &&
      rule.withinDays > 180
    )
      return null
    // With email, an exclusion is allowed to include non-sendable profiles;
    // the base campaign's suppression already removes those profiles.
    if (
      ![
        'purchased',
        'bought_product',
        'purchased_between',
        'spent',
        'engaged'
      ].includes(rule.kind)
    )
      return null
    const desired = definition({
      ...input.segment,
      include: [rule],
      exclude: []
    })
    const negative = live.find((s) => {
      const actual = sendConditions(s.attributes.definition, input.channel)
      return actual !== null && sameAudienceRules(actual, desired)
    })
    if (!negative) return null
    excluded.push(negative.id)
  }
  return {
    id: found.id,
    label: input.segment.name,
    excluded: [...new Set(excluded)]
  }
}
