// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { workspaceCode, workspaceRevision, workspaceSchema } from './workspace'
import {
  referenceCanvasCode,
  referenceDesign,
  documentDesign
} from './reference'
import {
  blueprint,
  text,
  section,
  button,
  image,
  gridSection
} from '@/features/email/design-engine/fixtures'
import { forStorage } from '@/features/email/design-engine/stored'

const tenantId = '11111111-1111-4111-8111-111111111111',
  jobId = '22222222-2222-4222-8222-222222222222',
  referenceId = '33333333-3333-4333-8333-333333333333'
const workspace = workspaceSchema.parse({
  tenantId,
  name: 'Example Brand',
  site: 'https://brand.example',
  bookVersion: 1,
  book: '{"sample":true}',
  colors: { ink: '#222222', paper: '#ffffff', accent: '#123456' },
  fonts: ['Inter'],
  logos: [],
  guidelines: []
})
const swap = {
  source: forStorage(
    blueprint({
      sections: [
        section({
          items: [
            text({ runs: [{ text: 'Competitor headline' }], role: 'headline' }),
            button()
          ]
        })
      ]
    })
  ),
  brand: {
    name: workspace.name,
    site: workspace.site,
    ink: '#222222',
    background: '#ffffff',
    accent: '#123456',
    dark: '#222222',
    headingFont: 'Inter',
    bodyFont: 'Inter',
    logo: null
  },
  products: [],
  words: {
    headline: ['Your new everyday'],
    body: ['Made for your routine.'],
    button: ['Explore']
  },
  rules: { offer: null, maxDiscountPercent: 0 }
}
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor

/** Minimal Plugin API fixture executes generated code, including page binding and replay. */
function fakeFigma(owner = '') {
  let sequence = 0
  const registry = new Map<string, MockNode>()
  class MockNode {
    id: string
    children: MockNode[] = []
    parent?: MockNode
    x = 0
    y = 0
    width = 100
    height = 100
    name = ''
    fontSize = 16
    fills: unknown[] = []
    private data = new Map<string, string>()
    private chars = ''
    constructor(readonly type: string) {
      this.id = '1:' + ++sequence
      registry.set(this.id, this)
    }
    getSharedPluginData(_namespace: string, k: string) {
      return this.data.get(k) || ''
    }
    setSharedPluginData(_namespace: string, k: string, v: string) {
      this.data.set(k, v)
    }
    resize(w: number, h: number) {
      this.width = w
      this.height = h
    }
    appendChild(child: MockNode) {
      if (child.parent)
        child.parent.children = child.parent.children.filter((n) => n !== child)
      child.parent = this
      this.children.push(child)
    }
    findAllWithCriteria({ types }: { types: string[] }): MockNode[] {
      return this.children.flatMap((c) => [
        ...(types.includes(c.type) ? [c] : []),
        ...c.findAllWithCriteria({ types })
      ])
    }
    get characters() {
      return this.chars
    }
    set characters(value: string) {
      this.chars = value
      this.height = Math.max(20, Math.ceil(value.length / 50) * 20)
    }
  }
  const root = new MockNode('DOCUMENT')
  root.setSharedPluginData('gros', 'tenant', owner)
  return {
    root,
    createPage: () => {
      const n = new MockNode('PAGE')
      root.appendChild(n)
      return n
    },
    createFrame: () => new MockNode('FRAME'),
    createText: () => new MockNode('TEXT'),
    createRectangle: () => new MockNode('RECTANGLE'),
    createEllipse: () => new MockNode('ELLIPSE'),
    loadFontAsync: async () => {},
    setCurrentPageAsync: async () => {},
    getNodeByIdAsync: async (id: string) => registry.get(id),
    createImageAsync: async () => ({ hash: 'test-image' })
  }
}
describe('brand workspace and competitor reference isolation', () => {
  it('interns repeated signed asset URLs before applying the native command size limit', () => {
    const url = 'https://example.com/a.png?signature=' + 'x'.repeat(2500)
    const bp = blueprint({
      sections: [
        section({
          height: 500,
          bottom: 0,
          items: Array.from({ length: 50 }, () =>
            image({ src: url, height: 10 })
          )
        })
      ]
    })
    const design = documentDesign(workspace, jobId, referenceId, bp, bp)
    design.assetNodes = { [url]: '1:7' }
    const code = referenceCanvasCode(design, '1:2', 'campaign')
    const unpacked = new Function(
      code.slice(0, code.indexOf('if(figma.root')) + 'return d;'
    )()
    expect(unpacked.assetNodes).toEqual({ [url]: '1:7' })
    expect(code.length).toBeLessThan(50000)
    expect(code).toContain('$a')
  })
  it('fits a long editable email inside the provider code limit and hydrates its fonts and text exactly', async () => {
    const bp = blueprint({
      sections: [
        section({
          height: 1000,
          items: Array.from({ length: 3 }, () => image({ height: 300 }))
        })
      ]
    })
    const design = documentDesign(workspace, jobId, referenceId, bp, bp)
    const layers = Array.from({ length: 210 }, (_, i) => ({
      type: 'text' as const,
      x: 0,
      y: (i % 70) * 2,
      width: 200,
      height: 40,
      rotation: 0,
      text: 'Brand words ' + i,
      font: { ...text().font, family: 'Poppins' },
      color: '#222222',
      align: 'left' as const
    }))
    design.artworks = Array.from({ length: 3 }, (_, i) => ({
      path: 's0.i' + i,
      background: '#ffffff',
      layers: layers.slice(i * 70, i * 70 + 70)
    }))
    const code = referenceCanvasCode(design, '1:2', 'campaign')
    expect(code.length).toBeLessThanOrEqual(50000)
    const unpacked = await new Function(
      code.slice(0, code.indexOf('if(figma.root')) + 'return d;'
    )()
    expect(
      unpacked.artworks.flatMap((a: { layers: unknown[] }) => a.layers)
    ).toEqual(layers)
    expect(unpacked.blueprint).toEqual(bp)
  })
  it('renders layered header, native graphics and a live footer without changing measured sections', async () => {
    const figma = fakeFigma(tenantId),
      page = figma.createPage()
    const bp = blueprint({
      margin: { top: 80, bottom: 140 },
      sections: [section({ height: 300, bottom: 0, items: [image()] })]
    })
    const design = documentDesign(workspace, jobId, referenceId, bp, bp)
    const asset = figma.createRectangle()
    asset.fills = [{ type: 'IMAGE', imageHash: 'owned' }]
    design.assetNodes = { 'https://example.com/a.png': asset.id }
    design.exactLayout = true
    const layer = {
      type: 'text' as const,
      x: 10,
      y: 10,
      width: 200,
      height: 50,
      rotation: 0,
      text: 'Brand words',
      font: text().font,
      color: '#333333',
      align: 'left' as const
    }
    design.artworks = [
      { path: 'header', background: '#ffffff', layers: [layer] },
      {
        path: 's0.i0',
        background: '#ffffff',
        layers: [
          layer,
          {
            type: 'ellipse',
            x: 150,
            y: 60,
            width: 80,
            height: 40,
            rotation: 15,
            color: '#123456',
            radius: 0
          }
        ]
      },
      { path: 'footer', background: '#ffffff', layers: [layer] }
    ]
    const run = new AsyncFunction(
      'figma',
      referenceCanvasCode(design, page.id, 'campaign')
    )
    const evidence = await run(figma)
    expect(evidence.frames).toHaveLength(2)
    const desktop = await figma.getNodeByIdAsync(evidence.frames[0].id)
    expect(
      desktop?.children.filter((n) => n.getSharedPluginData('gros', 'section'))
    ).toHaveLength(1)
    expect(
      desktop?.children.map((n) => n.getSharedPluginData('gros', 'chrome'))
    ).toContain('header')
    expect(
      desktop?.children.map((n) => n.getSharedPluginData('gros', 'chrome'))
    ).toContain('footer')
    expect(
      desktop?.children.some((n) => n.getSharedPluginData('gros', 'legal'))
    ).toBe(true)
    expect(desktop?.findAllWithCriteria({ types: ['ELLIPSE'] })).toHaveLength(1)
  })

  it('keeps clipped paired artwork together on phone instead of stacking partial images', async () => {
    const figma = fakeFigma(tenantId),
      page = figma.createPage(),
      s = gridSection(1)
    const row = s.items[0]
    if (row.type !== 'row') throw Error('fixture_row')
    row.gapBefore = 0
    row.height = 100
    row.keepOnPhone = false
    row.columns.forEach((c, i) =>
      Object.assign(c, {
        x: i * 300,
        width: 300,
        height: 100,
        bottom: 0,
        items: [image({ width: 300, height: 100 })]
      })
    )
    s.height = 100
    s.bottom = 0
    const bp = blueprint({ sections: [s], margin: { top: 0, bottom: 0 } })
    const design = documentDesign(workspace, jobId, referenceId, bp, bp)
    design.exactLayout = true
    design.artworks = [0, 1].map((i) => ({
      path: 's0.i0.c' + i + '.i0',
      background: '#ffffff',
      layers: [
        {
          type: 'text' as const,
          x: 0,
          y: 0,
          width: 200,
          height: 50,
          rotation: 0,
          text: 'Paired artwork',
          font: text().font,
          color: '#222222',
          align: 'left' as const
        }
      ]
    }))
    const result = await new AsyncFunction(
      'figma',
      referenceCanvasCode(design, page.id, 'campaign')
    )(figma)
    const phone = await figma.getNodeByIdAsync(result.frames[1].id)
    const nativeRow = phone
      ?.findAllWithCriteria({ types: ['FRAME'] })
      .find((n) => n.name === 'Columns')
    expect(
      nativeRow?.children.map((n) => ({ x: n.x, y: n.y, width: n.width }))
    ).toEqual([
      { x: 0, y: 0, width: 187.5 },
      { x: 187.5, y: 0, width: 187.5 }
    ])
    expect(
      JSON.parse(nativeRow!.getSharedPluginData('gros', 'row')).keepOnPhone
    ).toBe(true)
  })

  it('binds three pages to one tenant and reuses the same guideline snapshot', async () => {
    const figma = fakeFigma()
    const run = new AsyncFunction('figma', workspaceCode(workspace))
    const first = await run(figma),
      second = await run(figma)
    expect(first.pages.map((p: { name: string }) => p.name)).toEqual([
      '01 Brand Guidelines',
      '02 References',
      '03 Campaigns'
    ])
    expect(second.unchanged).toBe(true)
    expect(second.createdNodeIds).toEqual([])
    expect(first.revision).toBe(workspaceRevision(workspace))
  })
  it('refuses another brand file before writing', async () => {
    const figma = fakeFigma('other-tenant')
    await expect(
      new AsyncFunction('figma', workspaceCode(workspace))(figma)
    ).rejects.toThrow('wrong_brand_file')
    expect(figma.root.children).toHaveLength(0)
  })
  it('treats hostile guideline text as data', () => {
    const code = workspaceCode({
      ...workspace,
      book: '");throw new Error("injected"); //\n</script>'
    })
    expect(() => new AsyncFunction('figma', code)).not.toThrow()
  })
  it('replaces competitor copy and records immutable brand/reference revisions', () => {
    const design = referenceDesign(workspace, jobId, referenceId, swap)
    expect(JSON.stringify(design.blueprint)).not.toContain(
      'Competitor headline'
    )
    expect(JSON.stringify(design.structure)).not.toContain(
      'Competitor headline'
    )
    expect(design.brandRevision).toBe(workspaceRevision(workspace))
    expect(design.referenceRevision).toMatch(/^[a-f0-9]{64}$/)
    expect(design.assetUrls).toEqual([])
  })
  it('builds both editable layouts and replays without duplicate frames', async () => {
    const figma = fakeFigma()
    const setup = await new AsyncFunction('figma', workspaceCode(workspace))(
      figma
    )
    const design = referenceDesign(workspace, jobId, referenceId, swap)
    const code = referenceCanvasCode(design, setup.pages[2].id, 'campaign')
    const run = new AsyncFunction('figma', code)
    const first = await run(figma),
      second = await run(figma)
    expect(
      first.frames.map((f: { width: number; textCount: number }) => f.width)
    ).toEqual([600, 375])
    expect(
      first.frames.every(
        (f: { width: number; textCount: number }) => f.textCount >= 2
      )
    ).toBe(true)
    expect(second.existing).toBe(true)
    expect(second.createdNodeIds).toEqual([])
  })
  it('refuses unstripped competitor assets and mismatched brand contexts', () => {
    expect(() =>
      referenceDesign(workspace, jobId, referenceId, {
        ...swap,
        source: blueprint()
      })
    ).toThrow('bare_reference_required')
    expect(() =>
      referenceDesign(
        { ...workspace, name: 'Another Brand' },
        jobId,
        referenceId,
        swap
      )
    ).toThrow('wrong_brand_context')
  })
})

describe('exact desktop native geometry', () => {
  it('keeps measured section height instead of collapsing the reference into a compact template', async () => {
    const figma = fakeFigma()
    const pages = await new AsyncFunction('figma', workspaceCode(workspace))(
      figma
    )
    const design = referenceDesign(workspace, jobId, referenceId, swap)
    design.exactLayout = true
    const result = await new AsyncFunction(
      'figma',
      referenceCanvasCode(design, pages.pages[2].id, 'campaign')
    )(figma)
    const desktop = await figma.getNodeByIdAsync(result.frames[0].id)
    expect(desktop?.children[0].children[0].height).toBe(
      design.blueprint.sections[0].height
    )
  })
  it('blocks overflowing reference geometry instead of silently enlarging it', async () => {
    const figma = fakeFigma()
    const pages = await new AsyncFunction('figma', workspaceCode(workspace))(
      figma
    )
    const design = referenceDesign(workspace, jobId, referenceId, swap)
    design.exactLayout = true
    design.blueprint.sections[0].height = 1
    await expect(
      new AsyncFunction(
        'figma',
        referenceCanvasCode(design, pages.pages[2].id, 'campaign')
      )(figma)
    ).rejects.toThrow('exact_clone_section_overflow')
  })
})
