// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import {
  artworkDrawCode,
  checkArtworks,
  imageSlots,
  artworkCaptureCode
} from './artwork'
import {
  blueprint,
  section,
  image,
  font
} from '@/features/email/design-engine/fixtures'
const source = blueprint({
  margin: { top: 100, bottom: 200 },
  sections: [section({ items: [image()] })]
})
const artwork = {
  path: 's0.i0',
  background: '#ffffff',
  layers: [
    {
      type: 'text' as const,
      x: 0,
      y: 0,
      width: 200,
      height: 100,
      rotation: 0,
      text: '${evil()} `; delete()',
      font,
      color: '#333333',
      align: 'left' as const
    },
    {
      type: 'ellipse' as const,
      x: 120,
      y: 10,
      width: 80,
      height: 40,
      rotation: 15,
      color: '#123456',
      radius: 0
    },
    {
      type: 'image' as const,
      x: 80,
      y: 20,
      width: 100,
      height: 200,
      rotation: -12,
      src: 'https://example.com/a.png',
      fit: 'FIT' as const
    }
  ]
}
const allowed = ['https://example.com/a.png']
describe('editable layered reference artwork', () => {
  it('binds layers to existing image boxes and reserved header/footer regions', () => {
    expect(imageSlots(source).get('footer')?.height).toBe(140)
    expect(checkArtworks(source, [artwork], allowed)).toEqual([artwork])
    expect(() => checkArtworks(source, [artwork, artwork], allowed)).toThrow(
      'duplicate'
    )
    expect(() =>
      checkArtworks(source, [{ ...artwork, path: 's8.i0' }], allowed)
    ).toThrow('slot_missing')
    expect(() =>
      checkArtworks(
        source,
        [
          {
            ...artwork,
            layers: [
              { ...artwork.layers[2], src: 'https://foreign.example/a.png' }
            ]
          }
        ],
        allowed
      )
    ).toThrow('unapproved')
  })
  it('executes fixed native constructors with editable text, layering and rotated owned images', () => {
    type N = {
      type: string
      children: N[]
      width: number
      height: number
      [key: string]: unknown
    }
    const make = (type: string): N => ({
      type,
      children: [],
      width: 1,
      height: 1,
      resize(w: number, h: number) {
        this.width = w
        this.height = h
      },
      appendChild(n: N) {
        this.children.push(n)
      },
      setSharedPluginData() {}
    })
    const parent = make('FRAME'),
      figma = {
        createText: () => make('TEXT'),
        createRectangle: () => make('RECTANGLE'),
        createEllipse: () => make('ELLIPSE')
      }
    const run = new Function(
      'figma',
      'parent',
      'a',
      `const track=n=>n,paint=c=>[c],fontMap=new Map(),imageMap=new Map([['https://example.com/a.png','owned-hash']]);${artworkDrawCode};drawArtwork(parent,a,1);`
    )
    run(figma, parent, artwork)
    expect(parent.children.map((n) => n.type)).toEqual([
      'TEXT',
      'ELLIPSE',
      'RECTANGLE'
    ])
    expect(parent.children[0].characters).toBe(
      artwork.layers[0].type === 'text' ? artwork.layers[0].text : ''
    )
    expect(parent.children[2].rotation).toBe(-12)
    expect(parent.children[2].fills).toEqual([
      { type: 'IMAGE', imageHash: 'owned-hash', scaleMode: 'FIT' }
    ])
    expect(parent.clipsContent).toBe(true)
  })
  it('refuses a replaced image inside a native graphic before taking a screenshot', async () => {
    const screenshot = vi.fn(),
      imageNode = {
        fills: [{ type: 'IMAGE', imageHash: 'changed' }],
        getSharedPluginData: (_n: string, k: string) =>
          k === 'asset' ? allowed[0] : 'original'
      }
    const panel = {
      id: '1:3',
      width: 300,
      height: 200,
      findAll: () => [imageNode],
      screenshot,
      getSharedPluginData: () => 's0.i0'
    }
    const root = { type: 'FRAME', findAll: () => [panel] }
    const figma = {
      root: {
        getSharedPluginData: () => '11111111-1111-4111-8111-111111111111'
      },
      getNodeByIdAsync: async (id: string) =>
        id === '1:2' ? root : { type: 'PAGE' },
      setCurrentPageAsync: async () => {}
    }
    const run = new (Object.getPrototypeOf(async function () {}).constructor)(
      'figma',
      artworkCaptureCode({
        tenantId: '11111111-1111-4111-8111-111111111111',
        frameId: '1:2',
        pageId: '1:1',
        offset: 0,
        allowedImages: allowed
      })
    )
    await expect(run(figma)).rejects.toThrow(
      'changed_artwork_image_requires_review'
    )
    expect(screenshot).not.toHaveBeenCalled()
  })
  it('rejects absent native assets and hostile source code remains plain text', () => {
    const run = new Function(
      'figma',
      'parent',
      'a',
      `const track=n=>n,paint=c=>[c],fontMap=new Map(),imageMap=new Map();${artworkDrawCode};drawArtwork(parent,a,1);`
    )
    expect(() =>
      run(
        {},
        { setSharedPluginData() {} },
        { ...artwork, layers: [artwork.layers[2]] }
      )
    ).toThrow('asset_missing')
    expect(() =>
      artworkCaptureCode({
        tenantId: 'bad',
        frameId: '1:2',
        pageId: '1:1',
        offset: 0,
        allowedImages: allowed
      })
    ).toThrow()
  })
})
