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
const measuredSections = (count: number, height = 100) =>
  Array.from({ length: count }, (_, index) => ({
    ordinal: index + 1,
    x: 0,
    y: index * height,
    width: 600,
    height,
    columns: 1,
    headings: [],
    images: [],
    buttons: [],
    textLength: 0
  }))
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
      height: 2400,
      sections: measuredSections(24)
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
    expect(capture.mock.calls[0]![0]).toContain('data-gr-section="24"')
    expect(result.sections[23]?.blueprint).toMatchObject({
      version: 'html-structure-v1',
      metrics: { images: 1, columns: 1 },
      truncated: false
    })
    expect(result.sections[23]?.blueprint?.layout).toContain('height="100"')
    expect(result.digest).toHaveLength(64)
  })
  it('keeps complete larger email markup and reports capture failure without asking the owner for screenshots', async () => {
    const capture = vi.fn<import('./capture').CaptureDesign>(async () => ({
      bytes: new Uint8Array([255, 216, 255]),
      width: 600,
      height: 900,
      sections: measuredSections(1, 900)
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
  it('retains measured section boxes', async () => {
    const sections = [{ ...measuredSections(1, 300)[0]!, textLength: 5 }]
    const result = await sourceFromHtml(
      '<p>Hello</p>',
      { names: [], subject: 'Source' },
      async () => ({
        bytes: new Uint8Array([255, 216, 255]),
        width: 600,
        height: 300,
        sections,
        overflow: false
      })
    )
    expect(result.layout).toEqual({
      width: 600,
      height: 300,
      sections,
      overflow: false
    })
  })
  it('refuses more than forty sections before capture without dropping the end', async () => {
    const capture = vi.fn<import('./capture').CaptureDesign>()
    const row =
      '<tr><td><img width="600" height="100" src="https://cdn.example/slice.png"></td></tr>'
    await expect(
      sourceFromHtml(
        '<table width="600">' + row.repeat(41) + '</table>',
        { names: [], subject: 'Long source' },
        capture
      )
    ).rejects.toThrow('more than 40 sections')
    expect(capture).not.toHaveBeenCalled()
  })
  it('allows a complete forty-section reference with identical slices', async () => {
    const capture = vi.fn<import('./capture').CaptureDesign>(async () => ({
      bytes: new Uint8Array([255, 216, 255]),
      width: 600,
      height: 4000,
      sections: measuredSections(40)
    }))
    const row =
      '<tr><td><img width="600" height="100" src="https://cdn.example/slice.png"></td></tr>'
    const result = await sourceFromHtml(
      '<table width="600">' + row.repeat(40) + '</table>',
      { names: [], subject: 'Complete source' },
      capture
    )
    expect(result.sections).toHaveLength(40)
    expect(capture).toHaveBeenCalledOnce()
  })
  it('rejects absent, empty or unexplained missing new measurements before accepting a source', async () => {
    const html =
      '<table width="600"><tr><td>Header</td></tr><tr><td>Body</td></tr></table>'
    for (const sections of [undefined, [], measuredSections(1)])
      await expect(
        sourceFromHtml(html, { names: [], subject: 'Source' }, async () => ({
          bytes: new Uint8Array([255, 216, 255]),
          width: 600,
          height: 300,
          sections
        }))
      ).rejects.toThrow(/measur/)
  })
  it('omits only a proven CSS-hidden alternate and retains visible section ordinals', async () => {
    const html =
      '<style>.mobile-version{display:none}</style><table width="600"><tr class="mobile-version"><td>Mobile alternative</td></tr><tr><td>Desktop hero</td></tr></table>'
    const sections = [{ ...measuredSections(1)[0]!, ordinal: 2 }]
    const result = await sourceFromHtml(
      html,
      { names: [], subject: 'Source' },
      async () => ({
        bytes: new Uint8Array([255, 216, 255]),
        width: 600,
        height: 100,
        sections,
        hiddenSections: [1]
      })
    )
    expect(result.sections.map((s) => s.ordinal)).toEqual([2])
    expect(result.sections[0]?.html).toContain('Desktop hero')
    expect(result.sections[0]?.html).not.toContain('Mobile alternative')
    expect(result.layout?.sections).toEqual(sections)
  })
  it('uses rendered vertical order without renumbering the source', async () => {
    const html =
      '<table width="600"><tr><td>First authored row</td></tr><tr><td>Second authored row</td></tr></table>'
    const sections = measuredSections(2).map((s) => ({
      ...s,
      y: s.ordinal === 1 ? 100 : 0
    }))
    const result = await sourceFromHtml(
      html,
      { names: [], subject: 'Source' },
      async () => ({
        bytes: new Uint8Array([255, 216, 255]),
        width: 600,
        height: 200,
        sections
      })
    )
    expect(result.sections.map((s) => s.ordinal)).toEqual([2, 1])
  })
  it('removes source-authored markers before adding authoritative boundaries', async () => {
    const capture = vi.fn<import('./capture').CaptureDesign>(async () => ({
      bytes: new Uint8Array([255, 216, 255]),
      width: 600,
      height: 100,
      sections: measuredSections(1)
    }))
    await sourceFromHtml(
      '<table width="600" data-gr-section="39"><tr data-replica-section="40"><td data-gr-section="38">A real section</td></tr></table>',
      { names: [], subject: 'Source' },
      capture
    )
    const captured = capture.mock.calls[0]![0]
    expect(captured).toContain('data-gr-section="1"')
    expect(captured).not.toMatch(/data-(?:gr|replica)-section="(?:38|39|40)"/)
    expect(captured).not.toContain('data-replica-section')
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
