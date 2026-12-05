// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import type { LibraryItem } from '@/features/competitors/library/reference-library/model'
import {
  deferredPreviews,
  type OriginalPreviewReader
} from './deferred-previews'

const item = (id: string, over: Partial<LibraryItem> = {}): LibraryItem => ({
  id,
  source: 'competitor',
  tab: 'competitors',
  format: 'text',
  title: id,
  domain: 'northwind.example',
  from: 'Northwind',
  at: '2026-12-05',
  text: 'Saved text',
  preview: null,
  sample: false,
  ...over
})

describe('page-bounded original previews', () => {
  it('registers a large authorized collection without downloading, and reads only the displayed page', async () => {
    const read = vi.fn<OriginalPreviewReader>(async () => new Map())
    const plan = deferredPreviews(read)
    await plan.collect(
      Array.from({ length: 200 }, (_, i) => ({
        id: String(i),
        inbox_message_id: `inbox-${i}`
      }))
    )
    expect(read).not.toHaveBeenCalled()
    const page = Array.from({ length: 24 }, (_, i) => item(String(i)))
    expect(await plan.hydrate(page)).toEqual(page)
    expect(read.mock.calls[0]?.[0]).toHaveLength(24)
    expect(read.mock.calls[0]?.[0]).not.toContainEqual(
      expect.objectContaining({ id: '24' })
    )
  })

  it('keeps manual formats, original layouts, order and unavailable fallbacks', async () => {
    const read = vi.fn(
      async () =>
        new Map([
          ['m1', { html: '<p>Original</p>', format: 'design' as const }],
          ['m2', { html: '<p>Corrected</p>', format: 'design' as const }]
        ])
    )
    const plan = deferredPreviews(read)
    await plan.collect([
      { id: 'one', inbox_message_id: 'm1' },
      { id: 'two', inbox_message_id: 'm2', format_override: 'text' },
      { id: 'missing', inbox_message_id: 'gone' }
    ])
    const result = await plan.hydrate([
      item('two'),
      item('one'),
      item('missing')
    ])
    expect(result.map((r) => [r.id, r.format, r.original?.html])).toEqual([
      ['two', 'text', '<p>Corrected</p>'],
      ['one', 'design', '<p>Original</p>'],
      ['missing', 'text', undefined]
    ])
    expect(JSON.stringify(result)).not.toContain('inbox_message_id')
    expect(JSON.stringify(result)).not.toContain('format_override')
  })

  it('cannot hydrate another request or an upload that shares a competitor ID', async () => {
    const read = vi.fn<OriginalPreviewReader>(async () => new Map())
    const plan = deferredPreviews(read)
    await plan.collect([{ id: 'same', inbox_message_id: 'private' }])
    await plan.hydrate([item('unknown'), item('same', { source: 'import' })])
    await deferredPreviews(read).hydrate([item('same')])
    expect(read).not.toHaveBeenCalled()
  })
})
