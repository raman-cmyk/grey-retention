/**
 * The Campaigns autopilot rules (AUD-AUTO-001): what the owner sets on the
 * Campaigns page, and how the planner turns them into its inputs. Pure
 * functions, shared by the page, the server actions and the planner.
 */
export type Autopilot = {
  /** "Run my emails": GROS plans the next 15 days by itself. */
  enabled: boolean
  /** One tap: the autopilot starts nothing while paused. */
  paused: boolean
  /** 2, 3 or 4; null = GROS follows the store's Klaviyo rhythm. */
  sendsPerWeek: 2 | 3 | 4 | null
  /** No-email weekdays, 0 = Sunday … 6 = Saturday. */
  weekdays: number[]
  /** No-email dates, YYYY-MM-DD. */
  dates: string[]
  /** 0 before the first save. */
  revision: number
}

export const noAutopilot: Autopilot = {
  enabled: false,
  paused: false,
  sendsPerWeek: null,
  weekdays: [],
  dates: [],
  revision: 0
}

export const weekdayNames = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday'
] as const

const isoDate = /^\d{4}-\d{2}-\d{2}$/

/** A stored row (or nothing) as the rules. */
export function autopilotFrom(row: unknown): Autopilot {
  if (!row || typeof row !== 'object') return noAutopilot
  const r = row as Record<string, unknown>
  const sends = Number(r.sends_per_week)
  return {
    enabled: r.enabled === true,
    paused: r.enabled === true && typeof r.paused_at === 'string',
    sendsPerWeek: sends === 2 || sends === 3 || sends === 4 ? sends : null,
    weekdays: Array.isArray(r.blackout_weekdays)
      ? r.blackout_weekdays
          .map(Number)
          .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      : [],
    dates: Array.isArray(r.blackout_dates)
      ? r.blackout_dates.filter(
          (d): d is string => typeof d === 'string' && isoDate.test(d)
        )
      : [],
    revision: Number.isInteger(Number(r.revision)) ? Number(r.revision) : 0
  }
}

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/**
 * The no-email days inside a plan's window: every date on a no-email
 * weekday, and every no-email date, from `start` for `days` days.
 */
export function blackoutsIn(
  rules: Pick<Autopilot, 'weekdays' | 'dates'>,
  start: string,
  days: number
): string[] {
  const out = new Set<string>()
  const last = addDays(start, days - 1)
  for (let i = 0; i < days; i++) {
    const date = addDays(start, i)
    if (rules.weekdays.includes(new Date(`${date}T00:00:00Z`).getUTCDay()))
      out.add(date)
  }
  for (const date of rules.dates)
    if (date >= start && date <= last) out.add(date)
  return [...out].sort()
}

/**
 * The owner's no-email dates as typed: dates separated by commas, spaces
 * or new lines. Returns the dates in order, once each, or the words to fix.
 */
export function parseDates(
  text: string
): { dates: string[] } | { error: string } {
  const parts = text
    .split(/[\s,]+/)
    .map((p) => p.trim())
    .filter(Boolean)
  if (parts.length > 60) return { error: 'Choose at most 60 no-email dates.' }
  const dates = new Set<string>()
  for (const part of parts) {
    const ok =
      isoDate.test(part) &&
      new Date(`${part}T00:00:00Z`).toISOString().slice(0, 10) === part
    if (!ok)
      return {
        error: `“${part.slice(0, 20)}” is not a date. Write dates like 2026-12-25.`
      }
    dates.add(part)
  }
  return { dates: [...dates].sort() }
}

/** The rules in one line, for the panel's summary. */
export function rulesInWords(a: Autopilot): string {
  const sends = a.sendsPerWeek
    ? `${a.sendsPerWeek} emails a week`
    : 'your usual Klaviyo rhythm'
  const days = a.weekdays.map((d) => weekdayNames[d]).join(', ')
  const parts = [sends]
  if (days) parts.push(`no emails on ${days}`)
  if (a.dates.length)
    parts.push(
      `${a.dates.length} no-email date${a.dates.length === 1 ? '' : 's'}`
    )
  return parts.join(' · ')
}
