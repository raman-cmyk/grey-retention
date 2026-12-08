// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  context: vi.fn(),
  createClient: vi.fn(),
  service: vi.fn(),
  write: vi.fn(),
  revalidate: vi.fn()
}))
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: m.revalidate }))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: m.context
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: m.createClient }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: m.service }))
vi.mock('@/features/brand/onboarding/suggested-competitors', () => ({
  setBrandHidden: vi.fn()
}))
vi.mock('./breakdown-run', () => ({
  onDemandEveryMinutes: 10,
  writeBreakdownNow: m.write
}))

import { writeReportNow } from './actions'

const tenant = '00000000-0000-4000-8000-000000000101'
const service = { service: true }
function userDb(rows: unknown[] | null) {
  const filters: [string, unknown][] = []
  const builder = {
    select: () => builder,
    eq: (key: string, value: unknown) => {
      filters.push([key, value])
      return builder
    },
    limit: () =>
      Promise.resolve(
        rows
          ? { data: rows, error: null }
          : { data: null, error: { code: 'x' } }
      )
  }
  return { db: { from: () => builder }, filters }
}
const form = (fields: Record<string, string>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}
const ask = () =>
  writeReportNow({}, form({ domain: 'Northwind.example', name: 'Northwind' }))

beforeEach(() => {
  vi.clearAllMocks()
  m.context.mockResolvedValue({ tenantId: tenant, tenantRole: 'owner' })
  m.service.mockReturnValue(service)
})

describe('Write report now (INS-BRK-001)', () => {
  it('writes the report on a brand this workspace follows', async () => {
    const { db, filters } = userDb([{ capture_id: 'cap-1' }])
    m.createClient.mockResolvedValue(db)
    m.write.mockResolvedValue({ state: 'written', source: 'ai' })
    expect(await ask()).toEqual({ message: 'Report on Northwind written.' })
    // Checked with the owner's own rights, in this workspace, lower case.
    expect(filters).toEqual([
      ['tenant_id', tenant],
      ['active', true],
      ['competitor_captures.domain', 'northwind.example']
    ])
    expect(m.write).toHaveBeenCalledWith(service, 'cap-1')
    expect(m.revalidate).toHaveBeenCalledWith('/inspiration')
  })

  it('says how it was written, when it is already fresh, and when no email is ready', async () => {
    m.createClient.mockResolvedValue(userDb([{ capture_id: 'cap-1' }]).db)
    m.write.mockResolvedValueOnce({ state: 'written', source: 'facts' })
    expect((await ask()).message).toMatch(/written from the captured emails/)
    m.write.mockResolvedValueOnce({ state: 'fresh' })
    expect((await ask()).message).toMatch(/in the last 10 minutes/)
    m.write.mockResolvedValueOnce({ state: 'no_emails' })
    expect((await ask()).error).toMatch(/No available emails from Northwind/)
    m.write.mockResolvedValueOnce({ state: 'failed', code: 'save_failed' })
    expect((await ask()).error).toMatch(/could not be written/)
  })

  it('refuses staff, a brand not followed, and a bad form, writing nothing', async () => {
    m.context.mockResolvedValueOnce({ tenantId: tenant, tenantRole: 'staff' })
    expect((await ask()).error).toMatch(/Only the workspace owner/)
    m.createClient.mockResolvedValue(userDb([]).db)
    expect((await ask()).error).toMatch(/no longer follow this brand/)
    expect(
      (await writeReportNow({}, form({ domain: 'not a domain!' }))).error
    ).toMatch(/Reload the page/)
    m.createClient.mockResolvedValue(userDb(null).db)
    expect((await ask()).error).toMatch(/could not be written/)
    expect(m.write).not.toHaveBeenCalled()
  })
})
