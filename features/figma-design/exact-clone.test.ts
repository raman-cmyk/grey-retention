// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import {
  exactCloneAgent,
  planExactClone,
  type ExactCloneInput
} from './exact-clone'
import { assertExactLayout } from './exact-layout'
import {
  blueprint,
  section,
  text,
  gridSection,
  image
} from '@/features/email/design-engine/fixtures'
import { InMemoryMemoryStore } from '@/features/agents/memory'
import { InMemoryRunLog, type AiCall } from '@/features/agents/runtime'
import { workspaceSchema } from './workspace'
const tenantId = '11111111-1111-4111-8111-111111111111'
const source = blueprint({
  sections: Array.from({ length: 16 }, (_, i) =>
    section({
      ordinal: i + 1,
      items: [text({ runs: [{ text: 'Layout slot ' + i }] })]
    })
  )
})
const input: ExactCloneInput = {
  reference: source,
  original: { mediaType: 'image/png', base64: 'aW1hZ2U=' },
  workspace: workspaceSchema.parse({
    tenantId,
    name: 'Example',
    site: 'https://brand.example',
    bookVersion: 1,
    book: '{}',
    colors: { ink: '#222222', paper: '#ffffff', accent: '#123456' },
    fonts: ['Inter'],
    logos: [],
    guidelines: []
  }),
  archive: {
    tenantId,
    name: 'Example',
    knowledge: { verified: 'facts' },
    assets: Array.from({ length: 65 }, (_, i) => ({
      id: String(i),
      kind: 'brand_photo',
      label: 'Photo ' + i,
      url: 'https://brand.example/' + i + '.jpg',
      active: true,
      details: {}
    }))
  },
  rules: { maxDiscountPercent: 0 }
}
const answer = (document = source) => ({
  status: 'ready',
  documentJson: JSON.stringify(document),
  reason: ''
})
function context(content: unknown) {
  const ai: AiCall = vi.fn(async () => ({
    ok: true as const,
    content,
    provider: 'fake' as const,
    model: 'fake',
    costMicro: 0,
    inputTokens: 100,
    outputTokens: 100,
    settled: true
  }))
  return {
    tenantId,
    industry: null,
    callerKey: 'fixture-exact',
    memory: new InMemoryMemoryStore(),
    log: new InMemoryRunLog(),
    ai
  }
}
describe('exact reference prompt and fidelity contract', () => {
  it('actually sends the complete original image, all sections and all assets through the versioned runtime', async () => {
    const ctx = context(answer())
    const result = await planExactClone(input, ctx)
    expect(result.sections).toHaveLength(16)
    const call = vi.mocked(ctx.ai).mock.calls[0][0]
    expect(call.promptKey).toBe('figma-exact-reference-clone')
    expect(call.request.system).toContain('EXACT LAYOUT CLONING')
    expect(call.request.system).toContain(
      'Do not replace sixteen sections with six'
    )
    expect(call.request.system).toContain(
      'A smaller catalog may deliberately repeat a real product'
    )
    expect(call.request.system).toContain(
      'Adjacent clipped artwork slots CAN share'
    )
    expect(call.request.images).toEqual([input.original])
    const task = JSON.parse(call.request.user)
    expect(task.archive.assets).toHaveLength(65)
    expect(task.reference.sections).toHaveLength(16)
    expect(task.outputFormat).toHaveProperty('properties')
  })
  it('rejects the previous six-section shortcut and reordered/moved sections', async () => {
    await expect(
      planExactClone(
        input,
        context(answer({ ...source, sections: source.sections.slice(0, 6) }))
      )
    ).rejects.toThrow('section_count')
    for (const sections of [
      [...source.sections].reverse(),
      source.sections.map((s, i) =>
        i === 1 ? { ...s, height: s.height * 1.5 } : s
      )
    ])
      expect(() =>
        assertExactLayout(source, { ...source, sections }, [])
      ).toThrow('section_geometry')
  })
  it('will not plan without the original image or manufacture output after a blocked answer', async () => {
    const ctx = context(answer())
    await expect(
      planExactClone(
        { ...input, original: { mediaType: 'image/png', base64: '' } },
        ctx
      )
    ).rejects.toThrow('original reference screenshot')
    expect(ctx.ai).not.toHaveBeenCalled()
    await expect(
      planExactClone(
        input,
        context({
          status: 'blocked',
          documentJson: '',
          reason: 'Required overlap is unsupported'
        })
      )
    ).rejects.toThrow('Required overlap is unsupported')
  })
  it('retains a bounded diagnosis when the provider returns a verbose blocked reason', async () => {
    const reason = 'Required overlap is unsupported. '.repeat(80)
    const ctx = context({ status: 'blocked', documentJson: '', reason })
    await expect(planExactClone(input, ctx)).rejects.toThrow(
      'Exact clone blocked: ' + reason.slice(0, 1200)
    )
    expect(ctx.log.entries.at(-1)?.verdict).not.toBe('invalid_output')
  })
  it('resolves short owned asset IDs before validating the complete native plan', async () => {
    const ref = blueprint({
      sections: [section({ items: [image({ src: null })] })]
    })
    const planned = structuredClone(ref)
    const part = planned.sections[0].items[0]
    if (part.type !== 'image') throw Error('fixture')
    part.src = 'asset:0'
    const result = await planExactClone(
      { ...input, reference: ref },
      context({
        status: 'ready',
        documentJson: JSON.stringify({ blueprint: planned, artworks: [] }),
        reason: ''
      })
    )
    expect(result.sections[0].items[0]).toMatchObject({
      src: input.archive.assets[0].url
    })
    part.src = 'asset:foreign'
    await expect(
      planExactClone(
        { ...input, reference: ref },
        context({
          status: 'ready',
          documentJson: JSON.stringify({ blueprint: planned, artworks: [] }),
          reason: ''
        })
      )
    ).rejects.toThrow('unknown_asset_id')
  })
  it('rejects altered native slots, lost columns and foreign image URLs', () => {
    const row = gridSection(1),
      bp = blueprint({ sections: [row] })
    const changed = structuredClone(bp)
    const item = changed.sections[0].items.find((p) => p.type === 'row')!
    if (item.type === 'row') item.columns.pop()
    expect(() => assertExactLayout(bp, changed, [])).toThrow('columns_changed')
    const imageDocument = blueprint({
      sections: [
        section({
          items: [
            {
              type: 'image',
              role: 'photo',
              x: 0,
              width: 600,
              height: 300,
              gapBefore: 0,
              src: 'https://foreign.example/p.jpg',
              alt: 'Photo',
              href: null,
              radius: 0
            }
          ]
        })
      ]
    })
    expect(() => assertExactLayout(imageDocument, imageDocument, [])).toThrow(
      'unapproved_image'
    )
  })
  it('keeps generated exactness constraints when an admin edits the base prompt', async () => {
    const ctx = context(answer())
    const memory = {
      rulesFor: async () => [],
      brandBook: async () => null,
      promptEdit: async () => ({
        codeVersion: exactCloneAgent.version,
        n: 2,
        instructions: 'Use the original visual design carefully.',
        purpose: null
      })
    }
    await planExactClone(input, { ...ctx, memory })
    const call = vi.mocked(ctx.ai).mock.calls[0][0]
    expect(call.request.system).toContain(
      'Use the original visual design carefully.'
    )
    expect(call.request.system).toContain(
      'Section count, order and measured geometry are immutable'
    )
  })
})
