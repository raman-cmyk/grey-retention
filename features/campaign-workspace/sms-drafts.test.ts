// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { readSmsDrafts, saveSmsDraft } from './sms-drafts'
import type { SetupDb } from './setup-store'
const id = '00000000-0000-4000-8000-000000000001',
  actor = '00000000-0000-4000-8000-000000000002'
const row = {
  id,
  tenant_id: id,
  actor_id: actor,
  setup_id: id,
  position: 1,
  title: 'SMS launch',
  goal: 'Introduce the collection',
  send_at: '2099-04-03T10:00:00Z',
  timezone: 'UTC',
  body: 'Our new collection.',
  segment_id: null,
  revision: 2,
  created_at: '2026-12-15T00:00:00Z',
  updated_at: '2026-12-15T00:00:00Z'
}
function fixture() {
  const q: Record<string, unknown> = {
    then: (yes: (r: unknown) => unknown) =>
      Promise.resolve({ data: [row], error: null }).then(yes),
    maybeSingle: vi.fn().mockResolvedValue({ data: row, error: null })
  }
  for (const name of ['select', 'eq', 'order', 'limit'])
    q[name] = vi.fn(() => q)
  const rpc = vi.fn().mockResolvedValue({ data: null, error: null })
  return { q, rpc, db: { from: () => q, rpc } as unknown as SetupDb }
}
describe('owner SMS draft storage', () => {
  it('scopes list reads to session owner, workspace and submitted setup', async () => {
    const s = fixture()
    expect(await readSmsDrafts(s.db, id, actor, id)).toEqual([row])
    expect(s.q.eq).toHaveBeenCalledWith('tenant_id', id)
    expect(s.q.eq).toHaveBeenCalledWith('actor_id', actor)
    expect(s.q.eq).toHaveBeenCalledWith('setup_id', id)
  })
  it('uses a revision checked owner command and reads back only that owner’s result', async () => {
    const s = fixture()
    expect(
      await saveSmsDraft(s.db, id, actor, {
        id,
        revision: 1,
        body: row.body,
        segment: null
      })
    ).toEqual(row)
    expect(s.rpc).toHaveBeenCalledWith('save_campaign_sms_draft', {
      t: id,
      target: id,
      expected: 1,
      copy_text: row.body,
      segment: null
    })
    expect(s.q.eq).toHaveBeenCalledWith('actor_id', actor)
  })
  it('does not report a stale copy saved or leak raw database details', async () => {
    const s = fixture()
    s.rpc.mockResolvedValue({
      data: null,
      error: { code: 'PT409', message: 'internal table content' }
    })
    await expect(
      saveSmsDraft(s.db, id, actor, {
        id,
        revision: 1,
        body: row.body,
        segment: null
      })
    ).rejects.toThrow('changed')
    expect(s.q.maybeSingle).not.toHaveBeenCalled()
  })
})
