import { accessibilityProblems } from '@/features/email/build/accessibility'
// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { nativeExportCode, nativeEmailResult, plannedImageUrls } from './export'
import {
  blueprint,
  section,
  text,
  image
} from '@/features/email/design-engine/fixtures'
const tenantId = '11111111-1111-4111-8111-111111111111',
  frameId = '1:2',
  pageId = '1:1'
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
type FixtureNode = {
  visible: boolean
  children: FixtureNode[]
  getSharedPluginData: (namespace: string, key: string) => string
  [key: string]: unknown
}
function fixture() {
  const textPart = text({ runs: [{ text: 'Before Figma' }] })
  const imagePart = image({ width: 400, height: 400, x: 40, gapBefore: 30 })
  const bp = blueprint({
    sections: [section({ items: [textPart, imagePart] })]
  })
  const node = (
    data: Record<string, string>,
    props: Record<string, unknown> = {}
  ): FixtureNode => ({
    visible: true,
    children: [],
    getSharedPluginData: (_n: string, k: string) => data[k] || '',
    ...props
  })
  const solid = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }]
  const t = node(
    { part: JSON.stringify(textPart) },
    {
      type: 'TEXT',
      x: 40,
      y: 20,
      width: 520,
      height: 48,
      characters: 'Edited inside Figma',
      fontName: { family: 'Inter', style: 'Regular' },
      fontSize: 16,
      lineHeight: { unit: 'PIXELS', value: 24 },
      letterSpacing: { unit: 'PIXELS', value: 0 },
      textAlignHorizontal: 'CENTER',
      fills: [{ type: 'SOLID', color: { r: 0.2, g: 0.2, b: 0.2 } }]
    }
  )
  const pic = node(
    {
      part: JSON.stringify(imagePart),
      asset: imagePart.src!,
      imageHash: 'original'
    },
    {
      type: 'RECTANGLE',
      x: 40,
      y: 98,
      width: 400,
      height: 400,
      cornerRadius: 0,
      fills: [{ type: 'IMAGE', imageHash: 'original', scaleMode: 'FIT' }]
    }
  )
  const inner = node(
    {},
    {
      type: 'FRAME',
      x: 0,
      y: 0,
      width: 600,
      height: 550,
      fills: solid,
      children: [t, pic]
    }
  )
  const outer = node(
    { section: JSON.stringify({ ...bp.sections[0], items: [] }) },
    { type: 'FRAME', fills: solid, children: [inner] }
  )
  const root = node(
    { blueprint: JSON.stringify(bp) },
    {
      id: frameId,
      type: 'FRAME',
      width: 600,
      height: 550,
      fills: solid,
      children: [outer],
      findAllWithCriteria: () => []
    }
  )
  const figma = {
    root: node({ tenant: tenantId }),
    getNodeByIdAsync: async (id: string) =>
      id === frameId ? root : { id: pageId },
    setCurrentPageAsync: async () => {},
    getImageByHash: () => ({
      getSizeAsync: async () => ({ width: 800, height: 400 })
    })
  }
  const run = (artworkUrls?: Record<string, string>) =>
    new AsyncFunction(
      'figma',
      nativeExportCode({
        tenantId,
        frameId,
        pageId,
        allowedImages: [imagePart.src!],
        artworkUrls
      })
    )(figma)
  return { run, t, pic, inner, figma }
}
describe('actual native Figma export', () => {
  it('exports edited native copy and fits the actual image aspect ratio', async () => {
    const f = fixture(),
      r = await f.run(),
      parts = r.blueprint.sections[0].items
    expect(parts[0].runs[0].text).toBe('Edited inside Figma')
    expect(parts[1]).toMatchObject({
      x: 40,
      width: 400,
      height: 200,
      gapBefore: 130
    })
    const output = nativeEmailResult(r, {
      tenantId,
      frameId,
      fileKey: 'fixture',
      subject: 'Your daily care',
      preview: 'Explore'
    })
    expect(output.draft.html).toContain('Edited inside Figma')
    expect(output.draft.html).not.toContain('Before Figma')
    expect(output.draft.links).toContain('https://example.com/')
  })
  it('requires a captured native-panel asset and keeps the actual box and product link', async () => {
    const f = fixture(),
      get = f.pic.getSharedPluginData
    f.pic.id = '1:9'
    f.pic.getSharedPluginData = (n, k) =>
      k === 'artwork' ? 's0.i1' : get(n, k)
    await expect(f.run()).rejects.toThrow('native_artwork_export_required')
    const r = await f.run({ '1:9': 'https://storage.example/native-panel.png' })
    expect(r.blueprint.sections[0].items[1]).toMatchObject({
      src: 'https://storage.example/native-panel.png',
      width: 400,
      height: 400,
      href: 'https://example.com/'
    })
  })
  it('keeps a real saved headline accessible when the visible design is entirely graphic', () => {
    const native = blueprint({
      sections: [
        section({ items: [image({ alt: 'A brand product and its benefits' })] })
      ]
    })
    const output = nativeEmailResult(
      {
        tenantId,
        frameId,
        width: 600,
        height: 400,
        blueprint: native,
        accessibleHeading: 'Care <$1> every day'
      },
      {
        tenantId,
        frameId,
        fileKey: 'fixture',
        subject: 'Daily care',
        preview: ''
      }
    )
    expect(output.draft.html).toContain('<h1 style=')
    expect(output.draft.html).toContain('Care &lt;$1&gt; every day</h1>')
    expect(output.draft.html).toContain('clip:rect(0,0,0,0)')
    expect(
      accessibilityProblems(output.draft.html).some((p) =>
        p.problem.includes('no real heading')
      )
    ).toBe(false)
  })
  it('refuses a replaced native image rather than exporting an obsolete URL', async () => {
    const f = fixture()
    f.pic.fills = [{ type: 'IMAGE', imageHash: 'changed', scaleMode: 'FIT' }]
    await expect(f.run()).rejects.toThrow(
      'changed_image_requires_hosted_export'
    )
  })
  it('refuses unknown native layers and mixed fonts', async () => {
    const f = fixture()
    f.inner.children.push({
      visible: true,
      children: [],
      getSharedPluginData: () => ''
    })
    await expect(f.run()).rejects.toThrow('unmanaged_design_part')
    const g = fixture()
    g.t.fontName = Symbol('mixed')
    await expect(g.run()).rejects.toThrow('mixed_text_requires_review')
  })
  it('rejects another tenant and a wrong output frame', async () => {
    const f = fixture()
    f.figma.root.getSharedPluginData = () => 'different'
    await expect(f.run()).rejects.toThrow('wrong_brand_file')
    const g = fixture(),
      e = await g.run()
    expect(() =>
      nativeEmailResult(e, {
        tenantId,
        frameId: '2:2',
        fileKey: 'fixture',
        subject: 'Test',
        preview: ''
      })
    ).toThrow('wrong_native_export')
  })
})

describe('planned native image command scope', () => {
  it('keeps planned owned images and excludes unrelated archive URLs and foreign images', () => {
    const doc = {
      sections: [
        { items: [{ type: 'image', src: 'https://brand.example/a.png' }] }
      ],
      artworks: [
        {
          layers: [
            { type: 'image', src: 'https://brand.example/b.png' },
            { type: 'image', src: 'https://foreign.example/x.png' }
          ]
        }
      ]
    }
    expect(
      plannedImageUrls(doc, [
        'https://brand.example/a.png',
        'https://brand.example/b.png',
        'https://brand.example/unselected.png'
      ])
    ).toEqual(['https://brand.example/a.png', 'https://brand.example/b.png'])
    expect(
      plannedImageUrls(undefined, ['https://brand.example/a.png'])
    ).toEqual(['https://brand.example/a.png'])
  })
})
