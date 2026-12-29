import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({ one: vi.fn(), shown: vi.fn() }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({}) }))
vi.mock('@/features/design-packs/data', () => ({
  designPack: mocks.one,
  publishedPacks: mocks.shown
}))

import { flowLook } from './pack-store'
import { packOf } from './packs'

const db = (answer: object) => {
  const q = {
    select: () => q,
    eq: () => q,
    maybeSingle: async () => answer
  }
  return { from: () => q } as never
}
const settings = (data: object | null) => db({ data, error: null })
const mine = [{ id: 'mine' }]
const example = [{ id: 'example' }]

describe('the look of flows that are not built (FLOW-LOOK-001)', () => {
  beforeEach(() => {
    mocks.one.mockResolvedValue({ emails: mine })
    mocks.shown.mockResolvedValue([{ emails: example }])
  })
  it('is the pack or the style the store chose', async () => {
    expect(await flowLook(settings({ design_pack_id: 'p' }), 't')).toEqual({
      pack: null,
      emails: mine
    })
    expect(await flowLook(settings({ design_pack: 'clean' }), 't')).toEqual({
      pack: packOf('clean'),
      emails: []
    })
  })
  it('is the first shown pack until the store chooses', async () => {
    expect(await flowLook(settings(null), 't')).toEqual({
      pack: null,
      emails: example
    })
  })
  it('is the plain look, not somebody else’s, when the choice is unread', async () => {
    const unread = db({ data: null, error: { code: 'x' } })
    expect(await flowLook(unread, 't')).toEqual({ pack: null, emails: [] })
  })
})
