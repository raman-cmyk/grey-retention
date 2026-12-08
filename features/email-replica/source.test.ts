// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ original: vi.fn(), download: vi.fn() }))
vi.mock('@/features/campaign-workspace/reference-layout', () => ({
  readReferenceOriginal: m.original
}))
vi.mock('@/features/gros/file-store', async (original) => ({
  ...(await original<typeof import('@/features/gros/file-store')>()),
  downloadGrosFile: m.download
}))
import { readReplicaSource, sourceFromHtml } from './source'
import type { ReplicaRequest } from './contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
const id = '00000000-0000-4000-8000-000000000001'
const request: ReplicaRequest = {
  source: 'attachment',
  id,
  title: 'Reference replica',
  brief: 'Use our brand',
  plannedDate: null
}
beforeEach(() => vi.clearAllMocks())
describe('complete authorized reference inputs', () => {
  it('automatically captures the full sliced email, including more than ten visual assets', async () => {
    const capture = vi.fn<import('./capture').CaptureDesign>(async () => ({
      bytes: new Uint8Array([255, 216, 255]),
      width: 600,
      height: 2400
    }))
    const html =
      '<table width="600">' +
      Array.from(
        { length: 24 },
        (_, i) =>
          `<tr><td><img src="https://cdn.example/${i}.png" width="600" height="100"></td></tr>`
      ).join('') +
      '</table><img src="https://cdn.example/pixel.png" width="1" height="1">'
    const result = await sourceFromHtml(
      html,
      { names: ['Example'], subject: 'Source' },
      capture
    )
    expect(capture).toHaveBeenCalledOnce()
    expect(capture.mock.calls[0]![0]).toContain('/23.png')
    expect(result.images).toHaveLength(1)
    expect(result.images[0]!.mediaType).toBe('image/jpeg')
    expect(result.visualMap[0]).toContain('600px × 2400px')
    expect(result.html).not.toContain('pixel.png')
    expect(result.digest).toHaveLength(64)
  })
  it('keeps complete larger email markup and reports capture failure without asking the owner for screenshots', async () => {
    const capture = vi.fn<import('./capture').CaptureDesign>(async () => ({
      bytes: new Uint8Array([255, 216, 255]),
      width: 600,
      height: 900
    }))
    await sourceFromHtml(
      '<p>' + 'x'.repeat(90000) + '</p>',
      { names: [], subject: 'Long' },
      capture
    )
    expect(capture).toHaveBeenCalledOnce()
    await expect(
      sourceFromHtml(
        '<p>Design</p>',
        { names: [], subject: 'Source' },
        async () => {
          throw new Error(
            'A reference image could not load. Retry the capture.'
          )
        }
      )
    ).rejects.toThrow('Retry the capture')
  })
  it('rechecks library access before reading any brand data or capturing the original', async () => {
    m.original.mockResolvedValue(null)
    const db = { from: vi.fn() } as unknown as SupabaseClient<Database>
    await expect(
      readReplicaSource(db, 'tenant', 'chat', { ...request, source: 'library' })
    ).rejects.toThrow('unavailable to this workspace')
    expect(db.from).not.toHaveBeenCalled()
  })
  it('binds attachment reads to the current tenant and conversation', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { code: '42501' } }))
    await expect(
      readReplicaSource(
        { rpc } as unknown as SupabaseClient<Database>,
        'tenant-a',
        'private-chat',
        request
      )
    ).rejects.toThrow('attached to this conversation')
    expect(rpc).toHaveBeenCalledWith('gros_file_for_turn', {
      t: 'tenant-a',
      chat: 'private-chat',
      file: id
    })
    expect(m.download).not.toHaveBeenCalled()
  })
})
