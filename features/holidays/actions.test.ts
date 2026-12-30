import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const auth = vi.hoisted(() => ({ requireRequestContext: vi.fn() }))
const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
const env = vi.hoisted(() => ({ values: { AUTH_MODE: 'supabase' } }))
vi.mock('@/features/auth/application/request-context', () => auth)
vi.mock('@/lib/supabase/server', () => supabase)
vi.mock('@/lib/env/server', () => ({ getServerEnvironment: () => env.values }))

import {
  addClosedDays,
  addHolidayOnce,
  deleteClosedDays,
  deleteHoliday,
  saveHoliday,
  setHolidayCountry
} from './actions'

const tenant = '00000000-0000-4000-8000-000000000101'
const entry = '00000000-0000-4000-8000-000000000777'
function form(values: Record<string, string>) {
  const data = new FormData()
  for (const [k, v] of Object.entries(values)) data.set(k, v)
  return data
}
const good = {
  revision: '0',
  name: 'Brand anniversary',
  date: '2027-03-14',
  kind: 'holiday',
  repeats: 'on',
  notes: ''
}

let rpc: ReturnType<typeof vi.fn>
beforeEach(() => {
  env.values = { AUTH_MODE: 'supabase' }
  auth.requireRequestContext.mockResolvedValue({
    tenantId: tenant,
    tenantRole: 'owner'
  })
  rpc = vi.fn(async () => ({ data: { id: entry, revision: 1 }, error: null }))
  supabase.createClient.mockResolvedValue({ rpc })
})
afterEach(() => vi.clearAllMocks())

describe('saveHoliday', () => {
  it('adds an entry for the owner’s workspace', async () => {
    expect(await saveHoliday({}, form(good))).toEqual({
      message: 'Added “Brand anniversary”.'
    })
    expect(rpc).toHaveBeenCalledWith('save_holiday', {
      t: tenant,
      holiday_id: null,
      expected_revision: 0,
      name: 'Brand anniversary',
      event_date: '2027-03-14',
      kind: 'holiday',
      repeats_annually: true,
      notes: ''
    })
  })

  it('edits an entry with its revision', async () => {
    expect(
      await saveHoliday({}, form({ ...good, id: entry, revision: '3' }))
    ).toEqual({ message: 'Saved.' })
    expect(rpc).toHaveBeenCalledWith(
      'save_holiday',
      expect.objectContaining({ holiday_id: entry, expected_revision: 3 })
    )
  })

  it('refuses staff and demo sessions before reading the form', async () => {
    auth.requireRequestContext.mockResolvedValueOnce({
      tenantId: tenant,
      tenantRole: 'staff'
    })
    const data = form(good)
    const read = vi.spyOn(data, 'get')
    expect((await saveHoliday({}, data)).error).toMatch(
      /Only the workspace owner/
    )
    expect(read).not.toHaveBeenCalled()
    env.values = { AUTH_MODE: 'demo' }
    expect((await saveHoliday({}, form(good))).error).toMatch(/sign in again/)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('refuses bad input without saving', async () => {
    expect((await saveHoliday({}, form({ ...good, name: 'X' }))).error).toBe(
      'Name: at least 2 characters.'
    )
    expect(rpc).not.toHaveBeenCalled()
  })

  it('explains refusals in plain words', async () => {
    const cases = [
      [
        { code: 'PT409', message: 'This entry changed in another window' },
        /changed in another window/
      ],
      [
        { code: 'PT409', message: 'This entry was removed in another window' },
        /was removed/
      ],
      [{ code: '42501' }, /Only the workspace owner/],
      [{ code: '23514' }, /Check the entry/],
      [{ code: 'XX000' }, /Nothing was changed/]
    ] as const
    for (const [error, text] of cases) {
      rpc.mockResolvedValueOnce({ data: null, error })
      expect((await saveHoliday({}, form(good))).error).toMatch(text)
    }
  })
})

describe('addHolidayOnce, the button under a GROS reply (GROS-SMART-008)', () => {
  const asked = { ...good, kind: 'event' }
  let limit: ReturnType<typeof vi.fn>
  let eq: ReturnType<typeof vi.fn>
  const had = (rows: unknown[] | null) => {
    limit = vi.fn(async () =>
      rows
        ? { data: rows, error: null }
        : { data: null, error: { code: 'XX000' } }
    )
    eq = vi.fn(() => ({ limit }))
    supabase.createClient.mockResolvedValue({
      rpc,
      from: () => ({ select: () => ({ eq }) })
    })
  }
  const row = {
    name: 'Brand  Anniversary',
    event_date: '2020-03-14',
    repeats_annually: true
  }

  it('adds the day once', async () => {
    had([])
    expect(await addHolidayOnce({}, form(asked))).toEqual({
      message: 'Added “Brand anniversary”.'
    })
    expect(eq).toHaveBeenCalledWith('tenant_id', tenant)
    expect(rpc).toHaveBeenCalledWith(
      'save_holiday',
      expect.objectContaining({ t: tenant, holiday_id: null, kind: 'event' })
    )
  })

  it('adds nothing when it is already there', async () => {
    had([row])
    expect(await addHolidayOnce({}, form(asked))).toEqual({
      message: '“Brand anniversary” is already in your Holidays.'
    })
    expect(rpc).not.toHaveBeenCalled()
    // The same name on another day, or another year's one-off, is another entry.
    had([
      { ...row, event_date: '2020-04-14' },
      { ...row, repeats_annually: false }
    ])
    expect((await addHolidayOnce({}, form(asked))).message).toMatch(/^Added/)
  })

  it('says so when it is there for one year only (GROS-SMART-010)', async () => {
    const once = { ...row, event_date: '2027-03-14', repeats_annually: false }
    had([once])
    expect(await addHolidayOnce({}, form(asked))).toEqual({
      error: expect.stringMatching(/for 2027 only.*every year/)
    })
    expect(rpc).not.toHaveBeenCalled()
    had([once])
    // Without "every year" that entry is all he asked for.
    const single = form(asked)
    single.delete('repeats')
    expect((await addHolidayOnce({}, single)).message).toMatch(/already/)
  })

  it('saves nothing when the list cannot be read, for staff, or with an id', async () => {
    had(null)
    expect((await addHolidayOnce({}, form(asked))).error).toMatch(
      /Nothing was changed/
    )
    had([])
    expect(
      (await addHolidayOnce({}, form({ ...asked, id: entry, revision: '1' })))
        .error
    ).toMatch(/Settings, Holidays/)
    auth.requireRequestContext.mockResolvedValue({
      tenantId: tenant,
      tenantRole: 'staff'
    })
    expect((await addHolidayOnce({}, form(asked))).error).toMatch(
      /Only the workspace owner/
    )
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('deleteHoliday', () => {
  it('deletes with the revision the owner saw', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null })
    expect(await deleteHoliday({}, form({ id: entry, revision: '2' }))).toEqual(
      { message: 'Deleted.' }
    )
    expect(rpc).toHaveBeenCalledWith('delete_holiday', {
      t: tenant,
      holiday_id: entry,
      expected_revision: 2
    })
  })

  it('needs an id and a revision', async () => {
    expect(
      (await deleteHoliday({}, form({ id: 'x', revision: '2' }))).error
    ).toBe('Reload the page and try again.')
    expect(
      (await deleteHoliday({}, form({ id: entry, revision: '-1' }))).error
    ).toBe('Reload the page and try again.')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('refuses staff without deleting', async () => {
    auth.requireRequestContext.mockResolvedValueOnce({
      tenantId: tenant,
      tenantRole: 'staff'
    })
    expect(
      (await deleteHoliday({}, form({ id: entry, revision: '2' }))).error
    ).toMatch(/Only the workspace owner/)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('says when the entry was already removed or changed', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: 'PT409',
        message: 'This entry was removed in another window'
      }
    })
    expect(
      (await deleteHoliday({}, form({ id: entry, revision: '2' }))).error
    ).toBe('This entry was removed in another window. Reload the page.')
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PT409', message: 'This entry changed in another window' }
    })
    expect(
      (await deleteHoliday({}, form({ id: entry, revision: '2' }))).error
    ).toMatch(/changed in another window/)
  })
})

describe('setHolidayCountry', () => {
  it('saves a country from the list only', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null })
    expect(await setHolidayCountry({}, form({ country: 'AU' }))).toEqual({
      message: 'Country saved.'
    })
    expect(rpc).toHaveBeenCalledWith('set_holiday_country', {
      t: tenant,
      country: 'AU'
    })
    expect((await setHolidayCountry({}, form({ country: 'FR' }))).error).toBe(
      'Choose a country from the list.'
    )
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('refuses staff and explains database refusals', async () => {
    auth.requireRequestContext.mockResolvedValueOnce({
      tenantId: tenant,
      tenantRole: 'staff'
    })
    expect(
      (await setHolidayCountry({}, form({ country: 'AU' }))).error
    ).toMatch(/Only the workspace owner/)
    expect(rpc).not.toHaveBeenCalled()
    rpc.mockResolvedValueOnce({ data: null, error: { code: '23514' } })
    expect((await setHolidayCountry({}, form({ country: 'AU' }))).error).toBe(
      'Choose a country from the list.'
    )
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } })
    expect(
      (await setHolidayCountry({}, form({ country: 'AU' }))).error
    ).toMatch(/Only the workspace owner/)
  })
})

describe('closed days (GROS-SMART-011)', () => {
  const days = { from: '2027-01-03', to: '2027-01-10' }
  it('saves them once for the owner’s workspace', async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null })
    expect((await addClosedDays({}, form(days))).message).toContain('Saved.')
    expect(rpc).toHaveBeenCalledWith('save_closed_days', {
      t: tenant,
      first_day: '2027-01-03',
      last_day: '2027-01-10'
    })
    rpc.mockResolvedValueOnce({ data: false, error: null })
    expect(await addClosedDays({}, form(days))).toEqual({
      message: 'Sun 3 January to Sun 10 January 2027: already saved.'
    })
  })

  it('refuses staff and days that do not hold, before the database', async () => {
    for (const bad of [
      { from: 'soon', to: '2027-01-10' },
      { from: 'x', to: 'x' },
      { from: '5', to: '5' },
      { from: '2027-1-5', to: '2027-1-5' },
      { from: '2027-02-30', to: '2027-02-30' },
      { from: '', to: '' },
      { from: '2027-01-10', to: '2027-01-03' },
      { from: '2027-01-03', to: '2027-05-03' }
    ])
      expect((await addClosedDays({}, form(bad))).error).toBeTruthy()
    expect((await deleteClosedDays({}, form({ id: 'x' }))).error).toBeTruthy()
    auth.requireRequestContext.mockResolvedValue({
      tenantId: tenant,
      tenantRole: 'staff'
    })
    expect((await addClosedDays({}, form(days))).error).toContain('owner')
    expect((await deleteClosedDays({}, form({ id: entry }))).error).toContain(
      'owner'
    )
    expect(rpc).not.toHaveBeenCalled()
  })

  it('removes them, and says plainly when the database refuses', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null })
    expect(await deleteClosedDays({}, form({ id: entry }))).toEqual({
      message: 'Deleted.'
    })
    expect(rpc).toHaveBeenCalledWith('delete_closed_days', {
      t: tenant,
      days: entry
    })
    for (const [code, words] of [
      ['PT409', '50 closed periods'],
      ['42501', 'Only the workspace owner'],
      ['23514', 'over, or longer'],
      ['XX000', 'Nothing was changed']
    ] as const) {
      rpc.mockResolvedValueOnce({ data: null, error: { code } })
      expect((await addClosedDays({}, form(days))).error).toContain(words)
    }
  })
})
