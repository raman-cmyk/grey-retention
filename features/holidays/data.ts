import 'server-only'
import { defaultBrandPresentation } from '@/lib/branding/presentation'
import { validTimezone } from '@/lib/brand-time'
import { getServerEnvironment } from '@/lib/env/server'
import { createClient } from '@/lib/supabase/server'
import { readClosedDays, type ClosedDays } from './closed-days'
import { localDate, ownEntries, type OwnEntry } from './entries'
import {
  countryFromTimezone,
  isHolidayCountry,
  platformHolidays,
  type HolidayCountry,
  type PlatformHoliday
} from './platform'

export type HolidaysPage = {
  /** The brand's today (YYYY-MM-DD). */
  today: string
  /** Who manages the platform list (white-label: the product's name). */
  managedBy: string
  country: HolidayCountry
  /**
   * 'guess' when the owner has not chosen yet (from the timezone);
   * 'unknown' when the saved choice could not be read (no "guessed" note).
   */
  countrySource: 'saved' | 'guess' | 'unknown'
  platform: PlatformHoliday[]
  own: OwnEntry[] | null
  /** GROS-SMART-011: days without campaign emails; null when unreadable. */
  closed: ClosedDays[] | null
  state: 'ready' | 'missing_table' | 'load_failed' | 'demo' | 'no_database'
}

const missingColumn = new Set(['PGRST204', 'PGRST205', '42P01', '42703'])
/** More than any workspace keeps; the page never loads an unbounded list. */
export const holidayLimit = 500

/** What one workspace's Holidays & Events page shows. */
export async function holidaysPage(
  context: { tenantId: string; timezone: string },
  now = Date.now()
): Promise<HolidaysPage> {
  const timezone = validTimezone(context.timezone)
  const today = localDate(timezone, new Date(now))
  const guess = countryFromTimezone(timezone)
  const base = {
    today,
    managedBy: defaultBrandPresentation.productName,
    country: guess,
    countrySource: 'guess' as const
  }
  const page = (country: HolidayCountry, rest: Partial<HolidaysPage>) => ({
    ...base,
    ...rest,
    country,
    platform: platformHolidays({ country, from: today }),
    own: rest.own ?? null,
    closed: rest.closed ?? null,
    state: rest.state ?? 'ready'
  })
  if (getServerEnvironment().AUTH_MODE === 'demo')
    return page(guess, { state: 'demo' })
  const db = await createClient()
  if (!db) return page(guess, { state: 'no_database' })
  const [rows, preference, closed] = await Promise.all([
    db
      .from('holidays')
      .select('id,name,event_date,kind,repeats_annually,notes,revision')
      .eq('tenant_id', context.tenantId)
      .order('event_date')
      .limit(holidayLimit),
    db
      .from('holiday_preferences')
      .select('country')
      .eq('tenant_id', context.tenantId)
      .maybeSingle(),
    readClosedDays(db, context.tenantId, today).catch(() => null)
  ])
  const saved = preference.data?.country
  const country = saved && isHolidayCountry(saved) ? saved : guess
  const countrySource = preference.error
    ? ('unknown' as const)
    : saved
      ? ('saved' as const)
      : ('guess' as const)
  if (rows.error)
    return page(country, {
      countrySource,
      state: missingColumn.has(rows.error.code)
        ? 'missing_table'
        : 'load_failed'
    })
  return page(country, {
    countrySource,
    own: ownEntries(rows.data ?? [], today),
    closed
  })
}
