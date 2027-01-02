import { expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => null }))
vi.mock('@/features/onboarding/history/read', () => ({
  readKlaviyoHistory: async () => null
}))
const popups = vi.hoisted(() => ({ fail: false }))
vi.mock('@/features/popups/data', async (original) => ({
  ...(await original<typeof import('@/features/popups/data')>()),
  listBrandPopups: async () => {
    if (popups.fail) throw new Error('down')
    return []
  },
  approvedCodesOrNull: async () => ({ codes: [], offers: [] }),
  readPopupTests: async () => new Map()
}))

import type { ClientRequestContext } from '@/features/auth/domain/types'
import { readPlaces } from './places-read'
import type { Db } from './store'

const context = { tenantId: 't1' } as ClientRequestContext
const codes = [{ code: 'SAVE10', percent: 10, expiresAt: null }]

it('reads the live flows of a sample store, and says so', async () => {
  const { options, missing } = await readPlaces(context, {} as Db, [], codes)
  expect(missing).toEqual([])
  expect(options.length).toBeGreaterThan(0)
  for (const { place, weeks } of options) {
    expect(place).toMatchObject({ source: 'flow', sample: true })
    expect(place.facts[0]).toMatch(/^Last 90 days: [\d,]+ people/)
    expect(weeks).toBeLessThanOrEqual(12)
  }
})
it('names what it could not read', async () => {
  popups.fail = true
  const { options, missing } = await readPlaces(context, {} as Db, [], codes)
  expect(missing).toEqual(['popups'])
  expect(options.length).toBeGreaterThan(0)
})
