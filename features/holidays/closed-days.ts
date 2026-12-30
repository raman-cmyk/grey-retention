import type { FormResult } from '@/components/ui/action-form'

/** GROS-SMART-011: days the owner wants no campaign emails, both included. */
export type ClosedDays = { id: string; from: string; to: string }

/** The longest stretch one entry can be, like the database's check. */
export const closedSpan = 92

export const shiftDay = (date: string, days: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10)

/** Every closed day from `from` to `to`, each once, in order. */
export function closedDates(
  closed: readonly Pick<ClosedDays, 'from' | 'to'>[],
  from: string,
  to: string
) {
  const days: string[] = []
  for (let day = from; day <= to; day = shiftDay(day, 1))
    if (closed.some((c) => c.from <= day && day <= c.to)) days.push(day)
  return days
}

/** `date`, or the first day after it that he is not closed. */
export function openDay(
  date: string,
  known?: readonly Pick<ClosedDays, 'from' | 'to'>[] | null
) {
  const closed = known ?? []
  let day = date
  for (let i = 0; i <= closed.length; i++) {
    const shut = closed.find((c) => c.from <= day && day <= c.to)
    if (!shut) return day
    day = shiftDay(shut.to, 1)
  }
  return day
}

/** "Sun 3 January 2027", or "Sun 3 January to Sun 10 January 2027". */
export function closedWords({ from, to }: Pick<ClosedDays, 'from' | 'to'>) {
  const words = (date: string, year: boolean) =>
    new Intl.DateTimeFormat('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
      ...(year ? { year: 'numeric' } : {})
    })
      .format(new Date(`${date}T12:00:00Z`))
      .replace(',', '')
  return from === to
    ? words(from, true)
    : `${words(from, from.slice(0, 4) !== to.slice(0, 4))} to ${words(to, true)}`
}

type Rows = PromiseLike<{
  data: Record<string, unknown>[] | null
  error: { code?: string; message?: string } | null
}>
type Query = Rows & {
  eq(column: string, value: string): Query
  gte(column: string, value: string): Query
  order(column: string): Query
  limit(n: number): Query
}
/** The generated types do not know the newest table and commands yet. */
type Untyped = {
  from(table: 'closed_days'): { select(columns: string): Query }
  rpc(
    fn: 'save_closed_days' | 'delete_closed_days',
    args: Record<string, string>
  ): PromiseLike<{
    data: unknown
    error: { code?: string; message?: string } | null
  }>
}
export const closedDb = (db: unknown) => db as Untyped

/** Before the table exists nobody can have saved a closed day. */
const noTable = new Set(['PGRST205', '42P01'])

/**
 * This store's closed days that end on or after `from`, the first one
 * first. Throws when they can't be read: a caller never says there are none.
 */
export async function readClosedDays(
  db: unknown,
  tenantId: string,
  from: string
): Promise<ClosedDays[]> {
  const { data, error } = await closedDb(db)
    .from('closed_days')
    .select('id,starts_on,ends_on')
    .eq('tenant_id', tenantId)
    .gte('ends_on', from)
    .order('starts_on')
    .limit(200)
  if (error && noTable.has(error.code ?? '')) return []
  if (error || !data)
    throw Object.assign(new Error('closed_days_unreadable'), {
      code: 'closed_days_unreadable'
    })
  return data.map((row) => ({
    id: String(row.id),
    from: String(row.starts_on),
    to: String(row.ends_on)
  }))
}

/** What the owner reads when saving or removing them did not work. */
export function closedFailed(error: { code?: string }): FormResult {
  if (error.code === 'PT409')
    return {
      error:
        'You have 50 closed periods already. Delete one in Settings, Holidays first.'
    }
  if (error.code === '42501')
    return { error: 'Only the workspace owner can change closed days.' }
  if (error.code === '23514')
    return {
      error: 'These days are over, or longer than three months.'
    }
  return { error: 'We could not save this. Nothing was changed. Try again.' }
}
