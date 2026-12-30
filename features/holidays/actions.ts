'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import type { FormResult } from '@/components/ui/action-form'
import { getServerEnvironment } from '@/lib/env/server'
import { createClient } from '@/lib/supabase/server'
import {
  closedDb,
  closedFailed,
  closedSpan,
  closedWords,
  shiftDay
} from './closed-days'
import { readEntryForm } from './entries'
import { isHolidayCountry } from './platform'

async function ownerSession() {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return {
      error: 'Only the workspace owner can change holidays and events.'
    } as const
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo')
    return {
      error: 'Please sign in again. Your changes are still here.'
    } as const
  return { context, db } as const
}

function failed(
  error: { code?: string; message?: string },
  invalid = 'Check the entry and try again.'
): FormResult {
  const text = error.message ?? ''
  if (error.code === 'PT409')
    return {
      error: text.startsWith('This entry was removed')
        ? 'This entry was removed in another window. Reload the page.'
        : 'This entry changed in another window. Reload the page to see it, then try again.'
    }
  if (error.code === '42501')
    return { error: 'Only the workspace owner can change holidays and events.' }
  if (error.code === '23514') return { error: invalid }
  return { error: 'We could not save this. Nothing was changed. Try again.' }
}

/** Planning reads entries when it runs, so only this page needs a refresh. */
function refresh() {
  revalidatePath('/settings/holidays')
}

/** "Add entry" and "Save" on an existing entry. */
export async function saveHoliday(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const parsed = readEntryForm(form)
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? 'Check the entry.' }
  const v = parsed.data
  const { context, db } = session
  const saved = await db.rpc('save_holiday', {
    t: context.tenantId,
    // null adds a new entry; the generated type omits null.
    holiday_id: v.id as string,
    expected_revision: v.revision,
    name: v.name,
    event_date: v.date,
    kind: v.kind,
    repeats_annually: v.repeatsAnnually,
    notes: v.notes
  })
  if (saved.error) return failed(saved.error)
  refresh()
  return { message: v.id ? 'Saved.' : `Added “${v.name}”.` }
}

const sameName = (name: string) =>
  name.trim().toLowerCase().replace(/\s+/g, ' ')

/**
 * GROS-SMART-008: the button under a GROS reply. Adds the entry unless the
 * same name is already there on that day, so a second click adds nothing.
 */
export async function addHolidayOnce(
  state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const parsed = readEntryForm(form)
  if (!parsed.success || parsed.data.id)
    return { error: 'Add it in Settings, Holidays.' }
  const { name, date } = parsed.data
  const { context, db } = session
  const had = await db
    .from('holidays')
    .select('name,event_date,repeats_annually')
    .eq('tenant_id', context.tenantId)
    .limit(500)
  if (had.error) return failed(had.error)
  const same = had.data.filter(
    (row) =>
      sameName(row.name) === sameName(name) &&
      (row.event_date === date ||
        (row.repeats_annually && row.event_date.slice(5) === date.slice(5)))
  )
  if (!same.length) return saveHoliday(state, form)
  // The button said "every year": one year only is not what he asked for.
  return parsed.data.repeatsAnnually &&
    !same.some((row) => row.repeats_annually)
    ? {
        error: `“${name}” is in your Holidays for ${date.slice(0, 4)} only. Open Settings, Holidays to make it come back every year.`
      }
    : { message: `“${name}” is already in your Holidays.` }
}

const target = z.object({
  id: z.uuid(),
  revision: z.string().regex(/^\d+$/).transform(Number)
})

/** Delete one entry (after the owner confirms). */
export async function deleteHoliday(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const picked = target.safeParse({
    id: form.get('id'),
    revision: form.get('revision')
  })
  if (!picked.success) return { error: 'Reload the page and try again.' }
  const { context, db } = session
  const removed = await db.rpc('delete_holiday', {
    t: context.tenantId,
    holiday_id: picked.data.id,
    expected_revision: picked.data.revision
  })
  if (removed.error) return failed(removed.error)
  refresh()
  return { message: 'Deleted.' }
}

const closedForm = z.object({ from: z.iso.date(), to: z.iso.date() })

/**
 * GROS-SMART-011: the button under a GROS reply. Keeps these days free of
 * campaign emails; a second click adds nothing.
 */
export async function addClosedDays(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const days = closedForm.safeParse({
    from: form.get('from'),
    to: form.get('to')
  })
  if (
    !days.success ||
    days.data.from > days.data.to ||
    days.data.to > shiftDay(days.data.from, closedSpan)
  )
    return { error: 'Tell GROS the days again.' }
  const { context, db } = session
  const saved = await closedDb(db).rpc('save_closed_days', {
    t: context.tenantId,
    first_day: days.data.from,
    last_day: days.data.to
  })
  if (saved.error) return closedFailed(saved.error)
  refresh()
  return {
    message:
      saved.data === true
        ? 'Saved. New plans have no emails on these days. A plan you already have, emails you scheduled and your flows do not change.'
        : `${closedWords(days.data)}: already saved.`
  }
}

/** Removes one closed period (after the owner confirms). */
export async function deleteClosedDays(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const id = z.uuid().safeParse(form.get('id'))
  if (!id.success) return { error: 'Reload the page and try again.' }
  const { context, db } = session
  const removed = await closedDb(db).rpc('delete_closed_days', {
    t: context.tenantId,
    days: id.data
  })
  if (removed.error) return closedFailed(removed.error)
  refresh()
  return { message: 'Deleted.' }
}

/** Which country's platform holidays the workspace sees. */
export async function setHolidayCountry(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const country = form.get('country')
  if (typeof country !== 'string' || !isHolidayCountry(country))
    return { error: 'Choose a country from the list.' }
  const { context, db } = session
  const saved = await db.rpc('set_holiday_country', {
    t: context.tenantId,
    country
  })
  if (saved.error) return failed(saved.error, 'Choose a country from the list.')
  refresh()
  return { message: 'Country saved.' }
}
