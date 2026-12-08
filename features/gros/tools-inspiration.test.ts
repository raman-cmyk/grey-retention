// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  choices: vi.fn(),
  brands: vi.fn(),
  rows: vi.fn(),
  references: vi.fn(),
  original: vi.fn()
}))
vi.mock('@/features/email/build/reference-source', () => ({
  readReferenceRows: m.rows,
  toReferences: m.references
}))
vi.mock('@/features/campaign-workspace/reference-layout', () => ({
  originalReferenceLayout: m.original
}))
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
beforeEach(() => {
  vi.clearAllMocks()
  m.original.mockResolvedValue(null)
})

describe('GROS inspiration tool (INS-BRK-001)', () => {
  it('loads the selected authorized layout through the existing tenant/follow/hidden/observer gates', async () => {
    m.rows.mockResolvedValueOnce({ authorized: true })
    m.references.mockReturnValueOnce({
      emails: [
        {
          id: subject.id,
          synthetic: false,
          subject: 'Public subject',
          sections: [
            {
              blockType: 'hero',
              height: 320,
              purpose: 'Introduce the product',
              styles: ['light'],
              image: 'sect/private-path.jpg',
              text: 'Source-only wording 987'
            }
          ]
        }
      ]
    })
    const got = await databaseGrosTools(db, tenant).execute({
      ...tool,
      id: subject.id
    })
    expect(m.rows).toHaveBeenCalledWith(
      db,
      tenant,
      expect.any(Number),
      subject.id
    )
    expect(got.data).toMatchObject({
      id: subject.id,
      sections: [{ type: 'hero', height: 320, styles: ['light'] }]
    })
    expect(JSON.stringify(got.data)).not.toMatch(
      /private-path|Source-only wording 987/
    )
  })
  it('refuses an unavailable or sample reference without inventing a layout', async () => {
    m.rows.mockResolvedValue({})
    m.references.mockReturnValue({
      emails: [
        { id: subject.id, synthetic: true, subject: 'Example', sections: [] }
      ]
    })
    const got = await databaseGrosTools(db, tenant).execute({
      ...tool,
      id: subject.id
    })
    expect(got.data).toMatchObject({
      error: expect.stringContaining('unavailable')
    })
  })
  it('reads an authorized original layout when background tags are not ready', async () => {
    m.rows.mockResolvedValue({})
    m.references.mockReturnValue({ emails: [] })
    m.original.mockResolvedValue({
      id: subject.id,
      sections: [{ type: 'wide_image' }]
    })
    const got = await databaseGrosTools(db, tenant).execute({
      ...tool,
      id: subject.id
    })
    expect(m.original).toHaveBeenCalledWith(
      db,
      tenant,
      subject.id,
      expect.any(Number)
    )
    expect(got.data).toMatchObject({
      id: subject.id,
      sections: [{ type: 'wide_image' }]
    })
  })
  it('does not read an arbitrary resource URL as a reference', async () => {
    const got = await databaseGrosTools(db, tenant).execute({
      ...tool,
      id: 'https://example.com'
    })
    expect(got.data).toHaveProperty('error')
    expect(m.rows).not.toHaveBeenCalled()
  })
  it('keeps all section positions inside the tool budget', async () => {
    m.rows.mockResolvedValue({})
    m.references.mockReturnValue({
      emails: [
        {
          id: subject.id,
          synthetic: false,
          subject: 'S'.repeat(300),
          sections: Array.from({ length: 40 }, () => ({
            blockType: 'B'.repeat(60),
            height: 320,
            purpose: 'P'.repeat(80),
            styles: ['T'.repeat(32), 'U'.repeat(32)]
          }))
        }
      ]
    })
    const got = await databaseGrosTools(db, tenant).execute({
      ...tool,
      id: subject.id
    })
    expect(got.data).toMatchObject({
      sections: expect.arrayContaining([
        expect.objectContaining({ height: 320 })
      ])
    })
    expect((got.data as { sections: unknown[] }).sections).toHaveLength(40)
    expect(JSON.stringify(got.data).length).toBeLessThan(10000)
  })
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
