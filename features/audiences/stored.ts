import type { JourneyPeople } from '@/features/journey/people'
import type { BillCheck } from './bill-check'
import type { CustomerInsights, RawList, RawSegment } from './insights'

/** A read that found no orders: the segments and lists alone. */
export type EmptyInsights = {
  v: 1
  empty: true
  readAt: string
  segments: RawSegment[] | null
  lists: RawList[] | null
}

/**
 * What `customer_insights.insights` holds (AUD-INSIGHTS-001), with the
 * Klaviyo bill check when it was read (AUD-HOME-002; older reads have none).
 */
export type StoredInsights = (CustomerInsights | EmptyInsights) & {
  bill?: BillCheck
  /** FLOW-112: the group sizes of the Customer journey; older reads have none. */
  people?: JourneyPeople
}

/** The stored value, when it has the shape this version writes. */
export function storedInsights(value: unknown): StoredInsights | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (v.v !== 1 || typeof v.readAt !== 'string') return null
  if (v.empty === true) return value as EmptyInsights
  return v.headline && typeof v.headline === 'object' && Array.isArray(v.groups)
    ? (value as CustomerInsights)
    : null
}
