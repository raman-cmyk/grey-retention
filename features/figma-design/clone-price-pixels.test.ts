// @vitest-environment node
import { it, expect } from 'vitest'
import sharp from 'sharp'
import { measureClonePriceParts } from './clone-price-pixels'
import { detectCloneSection } from './clone-detection'
import { measuredReferenceAnalysisSchema } from './clone-reference-analysis-schema'
it('measures separate raised cents from actual ink and refuses ordinary same-baseline prices', async () => {
  const svg = (small: boolean) =>
    Buffer.from(
      `<svg width="100" height="40"><rect width="100" height="40" fill="white"/><path fill="black" d="M10 10h12v24H10z M30 10h12v24H30z M50 10h7v${small ? 12 : 24}h-7z M60 10h7v${small ? 12 : 24}h-7z"/></svg>`
    )
  const run = async (small: boolean) => {
    const png = await sharp(svg(small)).png().toBuffer(),
      m = await detectCloneSection('s', png, [
        {
          id: 'price',
          box: { x: 10, y: 10, width: 57, height: 24 },
          text: '$20.25',
          confidence: 0.9,
          words: [
            {
              id: 'w',
              text: '$20.25',
              box: { x: 10, y: 10, width: 57, height: 24 },
              confidence: 0.9
            }
          ]
        }
      ])
    const a = measuredReferenceAnalysisSchema.parse({
      section_index: 0,
      purpose: 'Price',
      background: {
        type: 'solid',
        colours: [],
        gradient: null,
        shared_with_header: false
      },
      edges: {
        top: {
          type: 'straight',
          path: null,
          colour_above: null,
          colour_below: null
        },
        bottom: {
          type: 'straight',
          path: null,
          colour_above: null,
          colour_below: null
        }
      },
      elements: [],
      scene_briefs: [],
      missed: [],
      distinctive_details: ['Raised cents'],
      unsupported: [],
      confidence: 1,
      notes_for_designer: ''
    })
    a.elements = [
      {
        id: 'price',
        role: 'price',
        group_id: null,
        paint_order: 1,
        shape: {
          corner_style: 'square',
          path: null,
          fill: 'none',
          gradient: null,
          border: null,
          shadow: null
        },
        text: null,
        image_slot: null,
        overlaps: [],
        rotation_deg: null,
        connector: null
      }
    ]
    return (await measureClonePriceParts(png, m, a)).elements.find(
      (e) => e.id === 'price'
    )!
  }
  expect((await run(true)).price_parts).toEqual({
    main: { x: 10, y: 10, width: 32, height: 24 },
    cents: { x: 50, y: 10, width: 17, height: 12 }
  })
  expect((await run(false)).price_parts).toBeUndefined()
})
