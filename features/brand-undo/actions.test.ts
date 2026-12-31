import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const m = vi.hoisted(() => ({ role: 'owner', rpc: vi.fn(), book: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: async () => ({ tenantId: 't1', tenantRole: m.role })
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: m.rpc })
}))
vi.mock('@/features/onboarding/brand-book-writes', () => ({
  rewriteBrandBookSoon: m.book
}))
import { undoBrandChange } from './actions'
import { readUndoable } from './read'
import { undoOf, type Undoable } from './undoable'

beforeEach(() => {
  m.role = 'owner'
  m.book.mockReset()
  m.rpc.mockReset().mockResolvedValue({ data: false, error: null })
})
const undo = (change: string) => {
  const form = new FormData()
  form.set('change', change)
  return undoBrandChange({}, form)
}

describe('undoing a Brand change (UI-BRAND-12)', () => {
  it('puts it back; the Brand book follows only changed facts', async () => {
    expect(await undo('12')).toEqual({ message: 'Undone.' })
    expect(m.rpc).toHaveBeenCalledWith('undo_brand_change', {
      t: 't1',
      change: '12'
    })
    expect(m.book).not.toHaveBeenCalled()
    m.rpc.mockResolvedValue({ data: true, error: null })
    await undo('13')
    expect(m.book).toHaveBeenCalledWith('t1')
  })
  it('refuses staff and anything that is no change', async () => {
    expect((await undo('x')).error).toBeTruthy()
    m.role = 'staff'
    expect((await undo('12')).error).toMatch(/owner/)
    expect(m.rpc).not.toHaveBeenCalled()
  })
  it.each([
    [{ code: 'PT409' }, /changed again/],
    [{ code: 'PT409', details: 'angle_limit' }, /6 angles/],
    [{ code: '23514', message: 'Choose a font found' }, /fonts from before/],
    [{ code: 'XX000' }, /not undone/]
  ])('says in words why not: %o', async (error, words) => {
    m.rpc.mockResolvedValue({ data: null, error })
    expect((await undo('12')).error).toMatch(words)
  })
})

describe('what can be undone', () => {
  it('is empty when unreadable, and one per part', async () => {
    const db = (answer: object) => ({ rpc: async () => answer }) as never
    expect(await readUndoable(db({ error: { code: 'x' } }), 't1')).toEqual([])
    const changes: Undoable[] = await readUndoable(
      db({ data: [{ id: 7, part: 'logo', target: 'dark', label: null }] }),
      't1'
    )
    expect(undoOf(changes, 'logo', 'dark')?.id).toBe('7')
    expect(undoOf(changes, 'logo', 'light')).toBeNull()
  })
})
