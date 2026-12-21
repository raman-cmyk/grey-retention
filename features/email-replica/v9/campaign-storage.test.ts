// @vitest-environment node
import { expect, it, vi } from 'vitest'
import type { ReferenceCampaign } from '../campaign-contract'
import type { CampaignDb } from '../campaign-store'
import { V9CampaignStorage, V9Yield } from './campaign-storage'

vi.mock('server-only', () => ({}))
const input = {
  bundles: { reference_package: {}, work_so_far: {}, task: {} },
  images: []
}
const row = {
  id: '00000000-0000-4000-8000-000000000002',
  tenant_id: '00000000-0000-4000-8000-000000000001',
  lease_token: '00000000-0000-4000-8000-000000000003'
} as ReferenceCampaign

function storage(verifiedRejection = false) {
  const files = new Map<string, string>()
  const rpc = vi.fn(async () => ({ error: null }))
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn(async () => ({
      data: verifiedRejection ? { id: 'run' } : null,
      error: null
    }))
  }
  const db = {
    rpc,
    from: () => query,
    storage: {
      from: () => ({
        download: async (path: string) =>
          files.has(path)
            ? { data: new Blob([files.get(path)!]), error: null }
            : { error: { statusCode: '404' } },
        upload: async (path: string, value: string) => {
          if (files.has(path)) return { error: { statusCode: '409' } }
          files.set(path, value)
          return { error: null }
        }
      })
    }
  } as unknown as CampaignDb
  return { db, rpc, files, query }
}

it('uses one dispatch receipt across workers and loads the saved result without making another call', async () => {
  const { db, rpc } = storage()
  const first = new V9CampaignStorage(db, row)
  const second = new V9CampaignStorage(db, row)
  const key = row.id + ':1:1A:1'
  const begun = await Promise.all([
    first.begin(key, 'same', input),
    second.begin(key, 'same', input)
  ])
  expect(begun.map((r) => r.state).sort()).toEqual(['claimed', 'started'])
  expect(rpc).toHaveBeenCalledTimes(1)
  await first.finish(key, {
    state: 'complete',
    output: { sections: 2 },
    runId: 'run'
  })
  await expect(
    new V9CampaignStorage(db, row).begin(key, 'same', input)
  ).resolves.toMatchObject({
    state: 'complete',
    output: { sections: 2 }
  })
  await expect(second.begin(key, 'changed', input)).resolves.toMatchObject({
    state: 'blocked'
  })
  expect(rpc).toHaveBeenCalledTimes(1)
})

it('hands off a new stage to the next lease and keeps the proven map separate from brand receipts', async () => {
  const { db, files } = storage()
  const store = new V9CampaignStorage(db, row)
  for (let i = 1; i <= 3; i++)
    await expect(
      store.begin(`${row.id}:1:1B-${i}:1`, String(i), input)
    ).resolves.toMatchObject({ state: 'claimed' })
  await expect(
    store.begin(`${row.id}:1:1B-4:1`, '4', input)
  ).rejects.toBeInstanceOf(V9Yield)
  await expect(
    store.begin(`${row.id}:1:1C-1:1`, '5', input)
  ).rejects.toBeInstanceOf(V9Yield)
  await store.writeMap('shared-map', { sections: 2 })
  await expect(store.readMap('shared-map')).resolves.toEqual({ sections: 2 })
  expect([...files.keys()].some((key) => key.startsWith('proven/'))).toBe(true)
})

it.each([true, false])(
  'recovers an old mapper only with a local rejection receipt (%s)',
  async (verifiedRejection) => {
    const { db, rpc, query } = storage(verifiedRejection)
    const key = row.id + ':1:1A:1'
    const initial = new V9CampaignStorage(db, row)
    await initial.begin(key, 'old-format', input)
    await initial.finish(key, {
      state: 'blocked',
      reason: 'Old request stopped',
      runId: 'run'
    })
    const next = new V9CampaignStorage(db, row)
    await expect(next.referenceEvidence()).resolves.toBe(
      verifiedRejection ? 'bounded' : 'legacy'
    )
    expect(query.eq).toHaveBeenCalledWith('caller_key', key)
    expect(query.eq).toHaveBeenCalledWith('cost_micro', 0)
    expect(query.is).toHaveBeenCalledWith('provider', null)
    expect(query.is).toHaveBeenCalledWith('model', null)
    await expect(
      next.begin(key, 'bounded-format', input)
    ).resolves.toMatchObject({
      state: verifiedRejection ? 'invalid' : 'blocked'
    })
    expect(rpc).toHaveBeenCalledTimes(1)
  }
)

it('admits only one unpaid-or-paid dispatch intent per guarded lease and resumes the saved answer', async () => {
  const { db } = storage()
  const first = new V9CampaignStorage(db, row)
  first.singleDispatch = true
  const a = row.id + ':1:1B-1:1'
  const b = row.id + ':1:1B-2:1'
  await expect(first.begin(a, 'a', input)).resolves.toEqual({
    state: 'claimed'
  })
  await first.finish(a, {
    state: 'complete',
    output: { ordinal: 1 },
    runId: 'a'
  })
  await expect(first.begin(b, 'b', input)).rejects.toBeInstanceOf(V9Yield)

  const next = new V9CampaignStorage(db, row)
  next.singleDispatch = true
  await expect(next.begin(a, 'a', input)).resolves.toMatchObject({
    state: 'complete'
  })
  await expect(next.begin(b, 'b', input)).resolves.toEqual({ state: 'claimed' })
})
