// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ choices: vi.fn(), brands: vi.fn() }))
vi.mock('./reference-choices', () => ({
  conversationReferenceChoices: m.choices,
  followedBrandBreakdowns: m.brands
}))
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { databaseGrosTools } from './tools'

const tenant = '00000000-0000-4000-8000-000000000101'
const db = {} as SupabaseClient<Database>
const tool = { name: 'inspiration' as const, question: null, id: null }
const subject = { id: '00000000-0000-4000-8000-000000000201', subject: 'Hi' }
const northwind = {
  brand: 'Northwind',
  website: 'northwind.example',
  breakdown: null
}
beforeEach(() => vi.clearAllMocks())

describe('GROS inspiration tool (INS-BRK-001)', () => {
  it('returns the subjects with each followed brand’s breakdown', async () => {
    m.choices.mockResolvedValueOnce({ data: [subject], error: null })
    m.brands.mockResolvedValueOnce({ data: [northwind], error: null })
    const got = await databaseGrosTools(db, tenant, {
      question: 'Break down Northwind'
    }).execute(tool)
    expect(m.brands).toHaveBeenCalledWith(db, tenant)
    expect(got.data).toMatchObject({ items: [subject], brands: [northwind] })
  })

  it('keeps the subjects when the breakdowns cannot be read, and says so', async () => {
    m.choices.mockResolvedValueOnce({ data: [subject], error: null })
    m.brands.mockResolvedValueOnce({ data: null, error: { code: '42501' } })
    const got = await databaseGrosTools(db, tenant).execute(tool)
    expect(got.data).toMatchObject({
      items: [subject],
      brands: { error: expect.stringMatching(/could not be read/) }
    })
  })
})
