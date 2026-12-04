/** The plan's cadence, discount-share and sitewide-spacing checks, per audience and local week. */
import { developmentPolicy } from '@/features/workflow/domain/policy'
export type PlanGuardRow = {
  id: string
  audienceId: string
  plannedAt: string
  discounted: boolean
  sitewide: boolean
  offerId: string | null
}
export function localWeek(value: string, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(new Date(value)),
    get = (type: string) => parts.find((p) => p.type === type)!.value
  const date = new Date(
    `${get('year')}-${get('month')}-${get('day')}T12:00:00Z`
  )
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
  return date.toISOString().slice(0, 10)
}
export function planningViolations(
  candidate: PlanGuardRow,
  others: PlanGuardRow[],
  timezone: string,
  policy = { weeklyCap: 5, discountCap: 40, sitewideGap: 7 }
) {
  const p = {
    weeklyCap: Math.min(policy.weeklyCap, developmentPolicy.weeklyAudienceCap),
    discountCap: Math.min(
      policy.discountCap,
      developmentPolicy.discountCapPercent
    ),
    sitewideGap: Math.max(
      policy.sitewideGap,
      developmentPolicy.sitewideSpacingDays
    )
  }
  const cohort = [
    ...others.filter(
      (r) =>
        r.id !== candidate.id &&
        r.audienceId === candidate.audienceId &&
        localWeek(r.plannedAt, timezone) ===
          localWeek(candidate.plannedAt, timezone)
    ),
    candidate
  ]
  const errors: string[] = []
  if (cohort.length > p.weeklyCap) errors.push('weekly_cadence')
  if (
    cohort.filter((r) => r.discounted).length * 100 >
    cohort.length * p.discountCap
  )
    errors.push('discount_share')
  if (
    candidate.sitewide &&
    others.some(
      (r) =>
        r.id !== candidate.id &&
        r.sitewide &&
        Math.abs(Date.parse(r.plannedAt) - Date.parse(candidate.plannedAt)) <
          p.sitewideGap * 86400000
    )
  )
    errors.push('sitewide_spacing')
  return errors
}
