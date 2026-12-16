// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { z } from 'zod'
import { CloneStageStore } from './clone-stage-store'
import type { FigmaJob } from './jobs'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
const job = {
  id: '11111111-1111-4111-8111-111111111111',
  lease_token: '22222222-2222-4222-8222-222222222222'
} as FigmaJob
const db = (rpc: ReturnType<typeof vi.fn>) =>
  ({ rpc }) as unknown as SupabaseClient<Database>
describe('durable clone stage receipts', () => {
  it('checkpoints a recovered known result without repeating its external call', async () => {
    const rpc = vi
        .fn()
        .mockResolvedValueOnce({
          data: { fresh: false, state: 'started', output: null },
          error: null
        })
        .mockResolvedValueOnce({ data: true, error: null }),
      execute = vi.fn(),
      recover = vi.fn(async () => ({ ok: true })),
      store = new CloneStageStore(db(rpc), job)
    expect(
      await store.run(
        'analyse:s1',
        {},
        z.object({ ok: z.boolean() }),
        execute,
        recover
      )
    ).toEqual({ ok: true })
    expect(execute).not.toHaveBeenCalled()
    expect(recover).toHaveBeenCalledOnce()
    expect(rpc.mock.calls[1][0]).toBe('finish_figma_clone_stage')
  })
  it('writes intent before work and reuses a completed result without another charge', async () => {
    const rpc = vi
        .fn()
        .mockResolvedValueOnce({
          data: { fresh: true, state: 'started', output: null },
          error: null
        })
        .mockResolvedValueOnce({ data: true, error: null })
        .mockResolvedValueOnce({
          data: { fresh: false, state: 'complete', output: { ok: true } },
          error: null
        }),
      execute = vi.fn(async () => {
        expect(rpc).toHaveBeenCalledTimes(1)
        return { ok: true }
      }),
      store = new CloneStageStore(db(rpc), job),
      schema = z.object({ ok: z.boolean() })
    await store.run('analyse:s1', { pixels: 'digest' }, schema, execute)
    expect(
      await store.run('analyse:s1', { pixels: 'digest' }, schema, execute)
    ).toEqual({ ok: true })
    expect(execute).toHaveBeenCalledTimes(1)
    expect(rpc.mock.calls[1][0]).toBe('finish_figma_clone_stage')
  })
  it('does not repeat an uncertain external call or call after a failed lease check', async () => {
    const execute = vi.fn(),
      rpc = vi
        .fn()
        .mockResolvedValueOnce({
          data: { fresh: false, state: 'started', output: null },
          error: null
        })
        .mockResolvedValueOnce({ error: { code: 'PT409' }, data: null }),
      store = new CloneStageStore(db(rpc), job)
    await expect(
      store.run('analyse:s1', {}, z.unknown(), execute)
    ).rejects.toThrow('reconciliation')
    await expect(
      store.run('analyse:s1', {}, z.unknown(), execute)
    ).rejects.toThrow('lease_or_input')
    expect(execute).not.toHaveBeenCalled()
  })
  it('does not record invalid provider output as complete', async () => {
    const rpc = vi.fn().mockResolvedValue({
        data: { fresh: true, state: 'started', output: null },
        error: null
      }),
      store = new CloneStageStore(db(rpc), job)
    await expect(
      store.run(
        'analyse:s1',
        {},
        z.string(),
        async () => 123 as unknown as string
      )
    ).rejects.toThrow()
    expect(rpc).toHaveBeenCalledTimes(1)
  })
})
it('reuses an earlier revision only when completed inputs match exactly', async () => {
  const { imageDigest } = await import('./clone-quality')
  const input = { measurement: 'pixels-a', prompt: 'v1' }
  const rows = [
    {
      state: 'complete',
      input_digest: imageDigest(Buffer.from(JSON.stringify(input))),
      output: 'known'
    },
    { state: 'complete', input_digest: 'different', output: 'stale' },
    {
      state: 'started',
      input_digest: imageDigest(Buffer.from(JSON.stringify(input))),
      output: 'uncertain'
    }
  ]
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: rows.shift(), error: null })
  }
  const store = new CloneStageStore(
    { from: () => query } as unknown as SupabaseClient<Database>,
    job
  )
  expect(await store.matching('analyse:s1', input, z.string())).toBe('known')
  expect(await store.matching('analyse:s1', input, z.string())).toBeNull()
  expect(await store.matching('analyse:s1', input, z.string())).toBeNull()
})
it('lists a pending batch without treating it as completed or allowing its external call to replay', async () => {
  const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({
        data: { state: 'started', output: null },
        error: null
      })
    },
    rpc = vi.fn(async () => ({
      data: { fresh: false, state: 'started', output: null },
      error: null
    })),
    store = new CloneStageStore(
      { from: () => query, rpc } as unknown as SupabaseClient<Database>,
      job
    ),
    execute = vi.fn()
  expect(await store.completed('map:0:batch:3:v2', z.string())).toBeNull()
  await expect(store.optional('map:0:batch:3:v2', z.string())).rejects.toThrow(
    'reconciliation'
  )
  await expect(
    store.run('map:0:batch:3:v2', {}, z.string(), execute)
  ).rejects.toThrow('reconciliation')
  expect(execute).not.toHaveBeenCalled()
})
