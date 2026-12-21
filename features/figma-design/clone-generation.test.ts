// @vitest-environment node
import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'
import {
  blueprint,
  section,
  image
} from '@/features/email/design-engine/fixtures'
import type { ExactCloneInput } from './exact-clone'
import { CloneStages } from './clone-loop'
import {
  planStagedClone,
  type CloneAsk,
  type CloneGenerationPorts
} from './clone-generation'
const asset = 'https://brand.example/owned.png'
async function fixture() {
  const original = await sharp({
    create: { width: 600, height: 100, channels: 3, background: '#ffffff' }
  })
    .png()
    .toBuffer()
  const input: ExactCloneInput = {
    reference: blueprint({
      margin: { top: 0, bottom: 0 },
      sections: [
        section({
          height: 100,
          bottom: 0,
          items: [image({ src: null, height: 100 })]
        })
      ]
    }),
    original: { mediaType: 'image/png', base64: original.toString('base64') },
    workspace: {
      tenantId: '11111111-1111-4111-8111-111111111111',
      name: 'Example',
      site: 'https://brand.example',
      bookVersion: 1,
      book: '{}',
      colors: { ink: '#222222', paper: '#ffffff', accent: '#123456' },
      fonts: ['Inter'],
      logos: [],
      guidelines: []
    },
    archive: {
      tenantId: '11111111-1111-4111-8111-111111111111',
      name: 'Example',
      knowledge: {},
      assets: [
        {
          id: 'product',
          kind: 'product',
          label: 'Real product',
          url: asset,
          active: true,
          details: {}
        }
      ]
    },
    visuals: [
      {
        image: { mediaType: 'image/png', base64: original.toString('base64') },
        assets: [
          {
            url: asset,
            label: 'Real product',
            column: 0,
            row: 0,
            available: true
          }
        ]
      }
    ],
    rules: {}
  }
  const measured = {
    id: 'photo',
    path: 's0.i0',
    box: { x: 0, y: 0, width: 600, height: 100 },
    kind: 'image' as const,
    text: '',
    confidence: 1,
    rotation: 0,
    fontSize: null,
    cornerRadius: 0,
    colour: null
  }
  const output = structuredClone(input.reference)
  output.sections[0].items = [image({ src: asset, height: 100 })]
  const responses: Record<string, unknown> = {
    'figma-clone-reference-analyst': {
      sectionId: 's1',
      purpose: 'Show a real product',
      elements: [
        {
          id: 'photo',
          role: 'product_cutout',
          paintOrder: 0,
          case: 'unchanged',
          lineCount: 0,
          styleContrast: '',
          overlaps: [],
          sceneBrief: null
        }
      ],
      missed: [],
      distinctiveDetails: ['Full-width product'],
      unsupported: []
    },
    'figma-clone-slot-mapper': {
      slots: [
        {
          sectionId: 's1',
          elementId: 'photo',
          source: 'BRAND_ASSET',
          assetId: 'product',
          fit: 'FIT',
          reason: 'Owned matching subject'
        }
      ],
      colours: [],
      fonts: [],
      generationRequests: [],
      facts: [],
      gaps: []
    },
    'figma-clone-copy-fitter': {
      copy: [],
      subject: 'Meet the collection',
      preview: ''
    },
    'figma-clone-section-builder': {
      sectionId: 's1',
      documentJson: JSON.stringify({ blueprint: output, artworks: [] }),
      elementMap: [{ elementId: 'photo', path: 's0.i0', layerIndex: null }],
      notes: []
    }
  }
  const ask: CloneAsk = vi.fn(async (definition) =>
    definition.output.parse(responses[definition.name])
  )
  const ports: CloneGenerationPorts = {
    ask,
    measure: vi.fn(async () => [measured]),
    measureText: vi.fn(async () => []),
    generateArt: vi.fn(async () => {
      throw Error('Unexpected image call')
    }),
    generatedAsset: vi.fn(async () => {
      throw Error('Unexpected generated asset')
    })
  }
  return { input, ports, responses }
}
describe('staged clone planning', () => {
  it('uses separate registered stages and replays saved stages without repeating calls', async () => {
    const { input, ports } = await fixture()
    const state = new CloneStages('fixture', null, async () => {})
    const result = await planStagedClone(input, ports, state)
    expect(result.document.sections).toHaveLength(1)
    expect(ports.ask).toHaveBeenCalledTimes(4)
    await planStagedClone(input, ports, state)
    expect(ports.ask).toHaveBeenCalledTimes(4)
    expect(ports.measure).toHaveBeenCalledTimes(1)
    expect(ports.measureText).toHaveBeenCalledTimes(1)
    expect(ports.generateArt).not.toHaveBeenCalled()
  })
  it('stops inconsistent source geometry before any metered stage', async () => {
    const { input, ports } = await fixture()
    input.reference.sections[0].height = 165
    await expect(
      planStagedClone(
        input,
        ports,
        new CloneStages('bad', null, async () => {})
      )
    ).rejects.toThrow('height_mismatch')
    expect(ports.ask).not.toHaveBeenCalled()
  })
  it('rejects uninspected assets, unresolved gaps and source omissions', async () => {
    for (const kind of ['asset', 'gap', 'missing'] as const) {
      const { input, ports, responses } = await fixture()
      if (kind === 'asset') input.visuals![0].assets[0].available = false
      if (kind === 'gap')
        (responses['figma-clone-slot-mapper'] as { gaps: unknown[] }).gaps = [
          { sectionId: 's1', elementId: 'photo', reason: 'No matching photo' }
        ]
      if (kind === 'missing')
        (
          responses['figma-clone-reference-analyst'] as { elements: unknown[] }
        ).elements = []
      await expect(
        planStagedClone(
          input,
          ports,
          new CloneStages(kind, null, async () => {})
        )
      ).rejects.toThrow(/uninspected|gaps|measurement_or_capability/)
      expect(ports.generateArt).not.toHaveBeenCalled()
    }
  })
  it('does not accept a complete-looking element map when the native box moved', async () => {
    const { input, ports, responses } = await fixture()
    const response = responses['figma-clone-section-builder'] as {
      documentJson: string
    }
    const document = JSON.parse(response.documentJson)
    document.blueprint.sections[0].items[0].x = 20
    response.documentJson = JSON.stringify(document)
    await expect(
      planStagedClone(
        input,
        ports,
        new CloneStages('moved', null, async () => {})
      )
    ).rejects.toThrow('changed_measured_box')
  })
})
