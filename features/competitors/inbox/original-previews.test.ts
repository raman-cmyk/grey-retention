// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const service = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: service }))
let originalPreviews: typeof import('./original-previews').originalPreviews

beforeEach(async () => {
  vi.resetModules()
  originalPreviews = (await import('./original-previews')).originalPreviews
})

afterEach(() => vi.resetAllMocks())
function database(originals: Record<string, string | null>, error = false) {
  const ids: string[][] = []
  const download = vi.fn(async (path: string) => ({
    data: originals[path] === null ? null : new Blob([originals[path] ?? '']),
    error: originals[path] === null ? { message: 'unavailable' } : null
  }))
  service.mockReturnValue({
    from: (table: string) => {
      expect(table).toBe('inbox_messages')
      return {
        select: () => ({
          in: async (_: string, chunk: string[]) => {
            ids.push(chunk)
            return {
              data: chunk.map((id) => ({ id, html_path: id })),
              error: error ? { message: 'unavailable' } : null
            }
          }
        })
      }
    },
    storage: {
      from: (bucket: string) => {
        expect(bucket).toBe('inbox-raw')
        return { download }
      }
    }
  })
  return { ids, download }
}
describe('original previews for authorized rows', () => {
  it('reads only supplied real inbox IDs, deduplicates, and ignores samples and uploads', async () => {
    const db = database({
      a: '<p>Launch</p><img width="600" height="400" src="https://cdn.example/hero.gif">'
    })
    const got = await originalPreviews([
      { inbox_message_id: 'a' },
      { inbox_message_id: 'a' },
      { inbox_message_id: 'sample', synthetic: true },
      {}
    ])
    expect(db.ids).toEqual([['a']])
    expect(db.download).toHaveBeenCalledTimes(1)
    expect(got.get('a')?.format).toBe('design')
    expect(got.get('a')?.html).toContain('https://cdn.example/hero.gif')
    expect(got.size).toBe(1)
  })
  it('classifies actual original words/images, excluding tracking pixels', async () => {
    database({
      text: '<p>A letter</p><img width="1" height="1" src="https://cdn.example/pixel.gif">',
      design:
        '<img width="600" height="800" src="https://cdn.example/hero.png">'
    })
    const got = await originalPreviews([
      { inbox_message_id: 'text' },
      { inbox_message_id: 'design' }
    ])
    expect(got.get('text')?.format).toBe('text')
    expect(got.get('design')?.format).toBe('design')
  })
  it('does not hide the other previews when one stored original is unavailable or oversized', async () => {
    database({ gone: null, large: 'x'.repeat(2_000_001), ok: '<p>Hello</p>' })
    expect([
      ...(
        await originalPreviews(
          ['gone', 'large', 'ok'].map((inbox_message_id) => ({
            inbox_message_id
          }))
        )
      ).keys()
    ]).toEqual(['ok'])
  })
  it('fails closed on metadata errors and never downloads unreturned rows', async () => {
    const db = database({ a: '<p>Hello</p>' }, true)
    expect((await originalPreviews([{ inbox_message_id: 'a' }])).size).toBe(0)
    expect(db.download).not.toHaveBeenCalled()
  })
  it('does not need a service client for sample content or an empty list', async () => {
    expect(
      (
        await originalPreviews([
          { synthetic: true, inbox_message_id: 'sample' }
        ])
      ).size
    ).toBe(0)
    expect(service).not.toHaveBeenCalled()
    service.mockReturnValue(null)
    expect((await originalPreviews([{ inbox_message_id: 'a' }])).size).toBe(0)
  })
  it('reuses a warm original, but still reads metadata and only returns requested rows', async () => {
    const db = database({ a: '<p>First</p>', b: '<p>Second</p>' })
    await originalPreviews([{ inbox_message_id: 'a' }])
    await originalPreviews([{ inbox_message_id: 'a' }])
    expect(db.download).toHaveBeenCalledTimes(1)
    expect(db.ids).toEqual([['a'], ['a']])
    const second = await originalPreviews([{ inbox_message_id: 'b' }])
    expect([...second.keys()]).toEqual(['b'])
    const failed = database({ a: '<p>First</p>' }, true)
    expect((await originalPreviews([{ inbox_message_id: 'a' }])).size).toBe(0)
    expect(failed.download).not.toHaveBeenCalled()
  })
})
