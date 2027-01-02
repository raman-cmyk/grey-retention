import type { UpcomingView } from './view'

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10)

/** The Monday of a day's week. */
const monday = (date: string) =>
  addDays(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7))

const day = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  })

/** The coming campaigns by week, in the order they go out. */
export function comingWeeks(rows: readonly UpcomingView[], today: string) {
  const now = monday(today)
  const weeks = new Map<string, UpcomingView[]>()
  for (const row of rows) {
    const start = row.date ? monday(row.date) : ''
    const week =
      start === ''
        ? 'No day yet'
        : start === now
          ? 'This week'
          : start === addDays(now, 7)
            ? 'Next week'
            : `${day(start)} to ${day(addDays(start, 6))}`
    weeks.set(week, [...(weeks.get(week) ?? []), row])
  }
  return [...weeks].map(([label, rows]) => ({ label, rows }))
}
