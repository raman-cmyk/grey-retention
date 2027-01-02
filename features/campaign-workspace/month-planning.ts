import { monthDays } from './contracts'
import { addDays } from './playbooks'

/** Only future days: the plan's build and approval screens also require these. */
export function monthPlanningRange(month: string, today: string) {
  const start = month + '-01'
  const end = monthDays(month)
    .filter((day) => day.current)
    .at(-1)!.date
  const tomorrow = addDays(today, 1)
  const from = start > tomorrow ? start : tomorrow
  const days = Math.max(
    0,
    Math.round((Date.parse(end) - Date.parse(from)) / 86400000) + 1
  )
  return { from, end, days }
}

/** Weekly frequency, prorated to the selected days and rounded to whole emails. */
export const monthEmailCount = (cadence: number, days: number) =>
  days > 0 ? Math.max(1, Math.round((cadence * days) / 7)) : 0
